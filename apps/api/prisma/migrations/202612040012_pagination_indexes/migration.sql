-- Additive composite indexes for deterministic, bounded pagination across Sales and high-volume collections

CREATE INDEX IF NOT EXISTS "sales_quotations_tenant_company_created_id_idx"
  ON "sales_quotations" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_orders_tenant_company_order_date_id_idx"
  ON "sales_orders" ("tenant_id", "company_id", "order_date" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_deliveries_tenant_company_created_id_idx"
  ON "sales_deliveries" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_invoices_tenant_company_issue_date_id_idx"
  ON "sales_invoices" ("tenant_id", "company_id", "issue_date" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_payments_tenant_company_payment_date_id_idx"
  ON "sales_payments" ("tenant_id", "company_id", "payment_date" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_credit_notes_tenant_company_issue_date_id_idx"
  ON "sales_credit_notes" ("tenant_id", "company_id", "issue_date" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_refund_requests_tenant_company_created_id_idx"
  ON "sales_refund_requests" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_returns_tenant_company_return_date_id_idx"
  ON "sales_returns" ("tenant_id", "company_id", "return_date" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_targets_tenant_company_period_end_created_id_idx"
  ON "sales_targets" ("tenant_id", "company_id", "period_end" DESC, "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_commission_rules_tenant_company_created_id_idx"
  ON "sales_commission_rules" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "sales_commissions_tenant_company_calculated_id_idx"
  ON "sales_commissions" ("tenant_id", "company_id", "calculated_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "workflow_executions_tenant_company_created_id_idx"
  ON "workflow_executions" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "workflow_approval_requests_tenant_company_created_id_idx"
  ON "workflow_approval_requests" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "pos_sales_tenant_company_sold_at_id_idx"
  ON "pos_sales" ("tenant_id", "company_id", "sold_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "online_orders_tenant_company_placed_at_id_idx"
  ON "online_orders" ("tenant_id", "company_id", "placed_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "travel_bookings_tenant_company_created_id_idx"
  ON "travel_bookings" ("tenant_id", "company_id", "created_at" DESC, "id" DESC);
