CREATE INDEX IF NOT EXISTS "company_invites_role_id_idx" ON "public"."company_invites"("role_id");

CREATE OR REPLACE FUNCTION "public"."current_auth_user_id"()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_sub TEXT;
BEGIN
  v_sub := NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '');
  IF v_sub IS NULL THEN
    v_sub := NULLIF(
      NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
      ''
    );
  END IF;
  RETURN v_sub::uuid;
END;
$$;

REVOKE ALL ON FUNCTION "public"."current_auth_user_id"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."current_auth_user_id"() TO authenticated, anon;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;
CREATE POLICY "deny_direct_prisma_migrations" ON "public"."_prisma_migrations"
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

CREATE POLICY "deny_direct_worker_job_logs" ON "public"."worker_job_logs"
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

-- ---------------------------------------------------------------------------
-- Identity, Company, Branch & RBAC Policies (Non-Recursive SECURITY INVOKER)
-- ---------------------------------------------------------------------------
CREATE POLICY "users_select_self" ON "public"."users"
  FOR SELECT TO authenticated
  USING ((SELECT "public"."current_auth_user_id"()) = "id");

CREATE POLICY "users_insert_self" ON "public"."users"
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT "public"."current_auth_user_id"()) = "id");

CREATE POLICY "users_update_self" ON "public"."users"
  FOR UPDATE TO authenticated
  USING ((SELECT "public"."current_auth_user_id"()) = "id")
  WITH CHECK ((SELECT "public"."current_auth_user_id"()) = "id");

CREATE POLICY "accounts_owner_select" ON "public"."accounts"
  FOR SELECT TO authenticated
  USING ((SELECT "public"."current_auth_user_id"()) = "owner_user_id");

CREATE POLICY "accounts_owner_insert" ON "public"."accounts"
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT "public"."current_auth_user_id"()) = "owner_user_id");

CREATE POLICY "accounts_owner_update" ON "public"."accounts"
  FOR UPDATE TO authenticated
  USING ((SELECT "public"."current_auth_user_id"()) = "owner_user_id")
  WITH CHECK ((SELECT "public"."current_auth_user_id"()) = "owner_user_id");

CREATE POLICY "accounts_owner_delete" ON "public"."accounts"
  FOR DELETE TO authenticated
  USING ((SELECT "public"."current_auth_user_id"()) = "owner_user_id");

CREATE POLICY "memberships_select_self" ON "public"."company_memberships"
  FOR SELECT TO authenticated
  USING ((SELECT "public"."current_auth_user_id"()) = "user_id");

CREATE POLICY "memberships_admin_insert" ON "public"."company_memberships"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "memberships_admin_update" ON "public"."company_memberships"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "memberships_admin_delete" ON "public"."company_memberships"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "companies_member_select" ON "public"."companies"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "companies"."id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "companies_account_owner_insert" ON "public"."companies"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."accounts" a
    WHERE a."id" = "account_id" AND a."owner_user_id" = (SELECT "public"."current_auth_user_id"())
  ));

CREATE POLICY "companies_owner_admin_update" ON "public"."companies"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "companies"."id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "companies"."id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "roles_member_select" ON "public"."roles"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "roles_admin_insert" ON "public"."roles"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "roles_admin_update" ON "public"."roles"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "roles_admin_delete" ON "public"."roles"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "branches_member_select" ON "public"."branches"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "branches_admin_insert" ON "public"."branches"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "branches_admin_update" ON "public"."branches"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "branches_admin_delete" ON "public"."branches"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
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
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "invites_admin_all" ON "public"."company_invites"
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_invites"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_invites"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "idempotency_admin_select" ON "public"."idempotency_records"
  FOR SELECT TO authenticated
  USING ("company_id" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "idempotency_records"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "audit_logs_admin_select" ON "public"."audit_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "audit_logs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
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
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "contacts_insert" ON "public"."contacts"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "contacts_update" ON "public"."contacts"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "contacts_delete" ON "public"."contacts"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

-- Customers
CREATE POLICY "customers_select" ON "public"."customers"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "customers_insert" ON "public"."customers"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "customers_update" ON "public"."customers"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "customers_delete" ON "public"."customers"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

-- Leads & FollowUps
CREATE POLICY "leads_select" ON "public"."leads"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "leads_insert" ON "public"."leads"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "leads_update" ON "public"."leads"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "leads_delete" ON "public"."leads"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "follow_ups_select" ON "public"."follow_up_tasks"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "follow_ups_insert" ON "public"."follow_up_tasks"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "follow_ups_update" ON "public"."follow_up_tasks"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "follow_ups_delete" ON "public"."follow_up_tasks"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

-- Products & Stock Adjustments
CREATE POLICY "products_select" ON "public"."products"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "products_insert" ON "public"."products"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory'])
  ));

CREATE POLICY "products_update" ON "public"."products"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory','Sales'])
  ));

CREATE POLICY "products_delete" ON "public"."products"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory'])
  ));

CREATE POLICY "stock_adjustments_select" ON "public"."stock_adjustments"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "stock_adjustments"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "stock_adjustments_insert" ON "public"."stock_adjustments"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "stock_adjustments"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory','Sales'])
  ));

-- Quotes & Line Items
CREATE POLICY "quotes_select" ON "public"."quotes"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "quotes_insert" ON "public"."quotes"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "quotes_update" ON "public"."quotes"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "quotes_delete" ON "public"."quotes"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "quote_line_items_select" ON "public"."quote_line_items"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "quote_line_items_write" ON "public"."quote_line_items"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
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
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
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
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

-- Sales Orders & Line Items
CREATE POLICY "sales_orders_select" ON "public"."sales_orders"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "sales_orders_insert" ON "public"."sales_orders"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory'])
  ));

CREATE POLICY "sales_orders_update" ON "public"."sales_orders"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory','Accountant'])
  ));

CREATE POLICY "sales_order_line_items_select" ON "public"."sales_order_line_items"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."sales_orders" o
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = o."company_id"
    WHERE o."id" = "sales_order_line_items"."order_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "sales_order_line_items_insert" ON "public"."sales_order_line_items"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."sales_orders" o
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = o."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE o."id" = "sales_order_line_items"."order_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory'])
  ));

-- Invoices, Line Items, Payments
CREATE POLICY "invoices_select" ON "public"."invoices"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "invoices_insert" ON "public"."invoices"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ));

CREATE POLICY "invoices_update" ON "public"."invoices"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ));

CREATE POLICY "invoice_line_items_select" ON "public"."invoice_line_items"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."invoices" i
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = i."company_id"
    WHERE i."id" = "invoice_line_items"."invoice_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "invoice_line_items_insert" ON "public"."invoice_line_items"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."invoices" i
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = i."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE i."id" = "invoice_line_items"."invoice_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ));

CREATE POLICY "payments_select" ON "public"."payments"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "payments"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "payments_insert" ON "public"."payments"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "payments"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant'])
  ));

-- Activity, Email Templates, Email Messages, Integrations, Sync, Automation
CREATE POLICY "activity_logs_select" ON "public"."activity_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "activity_logs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "activity_logs_insert" ON "public"."activity_logs"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "activity_logs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "email_templates_select" ON "public"."email_templates"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "email_templates_write" ON "public"."email_templates"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "email_templates_update" ON "public"."email_templates"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "email_messages_select" ON "public"."email_messages"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "email_messages"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "email_messages_insert" ON "public"."email_messages"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_messages"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "integration_connections_admin_all" ON "public"."integration_connections"
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "integration_connections"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "integration_connections"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "sync_logs_select" ON "public"."sync_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sync_logs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "automation_configs_select" ON "public"."automation_configs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "automation_configs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "automation_configs_update" ON "public"."automation_configs"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "automation_configs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "automation_configs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "automation_jobs_admin_select" ON "public"."automation_jobs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "automation_jobs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "automation_execution_logs_select" ON "public"."automation_execution_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "automation_execution_logs"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));
