-- Phase 4 Production Hardening Migration
-- Non-destructive additive constraints, indexes, and anti-escalation RLS policy hardening.

-- 1. Multi-tenant data integrity & deduplication indexes
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_company_id_order_id_key"
  ON "public"."invoices"("company_id", "order_id");

CREATE UNIQUE INDEX IF NOT EXISTS "contacts_company_id_google_resource_name_key"
  ON "public"."contacts"("company_id", "google_resource_name")
  WHERE "google_resource_name" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "contacts_company_id_google_resource_name_idx"
  ON "public"."contacts"("company_id", "google_resource_name");

CREATE UNIQUE INDEX IF NOT EXISTS "quotes_company_id_converted_order_id_key"
  ON "public"."quotes"("company_id", "converted_order_id")
  WHERE "converted_order_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "customers_company_id_email_normalized_idx"
  ON "public"."customers"("company_id", "email_normalized");

CREATE INDEX IF NOT EXISTS "leads_company_id_email_normalized_idx"
  ON "public"."leads"("company_id", "email_normalized");

-- 2. Database-level financial & inventory invariants (idempotent CHECK constraints)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_stock_quantity_non_negative') THEN
    ALTER TABLE "public"."products"
      ADD CONSTRAINT "products_stock_quantity_non_negative" CHECK ("stock_quantity" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_amount_positive') THEN
    ALTER TABLE "public"."payments"
      ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_balance_due_non_negative') THEN
    ALTER TABLE "public"."invoices"
      ADD CONSTRAINT "invoices_balance_due_non_negative" CHECK ("balance_due" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_amount_paid_non_negative') THEN
    ALTER TABLE "public"."invoices"
      ADD CONSTRAINT "invoices_amount_paid_non_negative" CHECK ("amount_paid" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_total_non_negative') THEN
    ALTER TABLE "public"."invoices"
      ADD CONSTRAINT "invoices_total_non_negative" CHECK ("total" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_total_non_negative') THEN
    ALTER TABLE "public"."quotes"
      ADD CONSTRAINT "quotes_total_non_negative" CHECK ("total" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_orders_total_non_negative') THEN
    ALTER TABLE "public"."sales_orders"
      ADD CONSTRAINT "sales_orders_total_non_negative" CHECK ("total" >= 0);
  END IF;
END $$;

-- 3. Harden RLS policies against role escalation & cover missing write policies
DROP POLICY IF EXISTS "memberships_admin_insert" ON "public"."company_memberships";
CREATE POLICY "memberships_admin_insert" ON "public"."company_memberships"
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM "public"."company_memberships" cm
      INNER JOIN "public"."roles" actor_role ON actor_role."id" = cm."role_id"
      INNER JOIN "public"."roles" target_role ON target_role."id" = "company_memberships"."role_id"
      WHERE cm."company_id" = "company_memberships"."company_id"
        AND target_role."company_id" = "company_memberships"."company_id"
        AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
        AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
        AND (
          actor_role."name" = 'Owner'
          OR (actor_role."name" = 'Admin' AND target_role."name" <> 'Owner')
        )
    )
  );

DROP POLICY IF EXISTS "memberships_admin_update" ON "public"."company_memberships";
CREATE POLICY "memberships_admin_update" ON "public"."company_memberships"
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM "public"."company_memberships" cm
      INNER JOIN "public"."roles" actor_role ON actor_role."id" = cm."role_id"
      INNER JOIN "public"."roles" existing_role ON existing_role."id" = "company_memberships"."role_id"
      WHERE cm."company_id" = "company_memberships"."company_id"
        AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
        AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
        AND (
          actor_role."name" = 'Owner'
          OR (actor_role."name" = 'Admin' AND existing_role."name" <> 'Owner')
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM "public"."company_memberships" cm
      INNER JOIN "public"."roles" actor_role ON actor_role."id" = cm."role_id"
      INNER JOIN "public"."roles" next_role ON next_role."id" = "company_memberships"."role_id"
      WHERE cm."company_id" = "company_memberships"."company_id"
        AND next_role."company_id" = "company_memberships"."company_id"
        AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
        AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
        AND (
          actor_role."name" = 'Owner'
          OR (actor_role."name" = 'Admin' AND next_role."name" <> 'Owner')
        )
    )
  );

DROP POLICY IF EXISTS "memberships_admin_delete" ON "public"."company_memberships";
CREATE POLICY "memberships_admin_delete" ON "public"."company_memberships"
  FOR DELETE TO authenticated
  USING (
    "company_memberships"."user_id" <> (SELECT "public"."current_auth_user_id"())
    AND EXISTS (
      SELECT 1
      FROM "public"."company_memberships" cm
      INNER JOIN "public"."roles" actor_role ON actor_role."id" = cm."role_id"
      INNER JOIN "public"."roles" existing_role ON existing_role."id" = "company_memberships"."role_id"
      WHERE cm."company_id" = "company_memberships"."company_id"
        AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
        AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
        AND (
          actor_role."name" = 'Owner'
          OR (actor_role."name" = 'Admin' AND existing_role."name" <> 'Owner')
        )
    )
  );

DROP POLICY IF EXISTS "email_templates_delete" ON "public"."email_templates";
CREATE POLICY "email_templates_delete" ON "public"."email_templates"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

DROP POLICY IF EXISTS "email_messages_update" ON "public"."email_messages";
CREATE POLICY "email_messages_update" ON "public"."email_messages"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_messages"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_messages"."company_id"
      AND cm."user_id" = (SELECT "public"."current_auth_user_id"())
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));
