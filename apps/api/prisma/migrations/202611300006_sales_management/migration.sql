-- Sales Management & Notifications Module

CREATE TYPE "SalesQuotationStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONVERTED', 'EXPIRED', 'SUPERSEDED');
CREATE TYPE "SalesOrderStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'INVOICED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "SalesDeliveryStatus" AS ENUM ('PENDING', 'PICKED', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED');
CREATE TYPE "SalesInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOIDED');
CREATE TYPE "SalesCreditNoteStatus" AS ENUM ('DRAFT', 'ISSUED', 'APPLIED', 'VOIDED');
CREATE TYPE "SalesRefundStatus" AS ENUM ('PENDING', 'APPROVED', 'PROCESSED', 'REJECTED');
CREATE TYPE "SalesReturnStatus" AS ENUM ('REQUESTED', 'RECEIVED', 'COMPLETED', 'REJECTED');
CREATE TYPE "SalesCommissionTrigger" AS ENUM ('ON_INVOICE', 'ON_PAYMENT');
CREATE TYPE "SalesCommissionStatus" AS ENUM ('ACCRUED', 'APPROVED', 'PAID', 'CANCELLED');
CREATE TYPE "NotificationCategory" AS ENUM ('SALES', 'CRM', 'INVENTORY', 'PROCUREMENT', 'ACCOUNTING', 'SYSTEM');

CREATE TABLE "sales_quotations" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "quotation_number" VARCHAR(48) NOT NULL,
  "revision_number" INTEGER NOT NULL DEFAULT 1,
  "parent_quotation_id" UUID,
  "customer_id" UUID NOT NULL,
  "lead_id" UUID,
  "salesperson_user_id" UUID,
  "price_list_id" UUID,
  "warehouse_id" UUID,
  "status" "SalesQuotationStatus" NOT NULL DEFAULT 'DRAFT',
  "issue_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "valid_until" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "base_total_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "requires_approval" BOOLEAN NOT NULL DEFAULT false,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "rejected_reason" VARCHAR(400),
  "terms_and_conditions" VARCHAR(2000),
  "notes" VARCHAR(1000),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_quotations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_quotations_num_uniq" UNIQUE ("company_id", "quotation_number"),
  CONSTRAINT "sales_quotations_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_quotations_nonneg_chk" CHECK ("total_amount" >= 0 AND "exchange_rate" > 0),
  CONSTRAINT "sales_quotations_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_quotations_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_quotations_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotations_customer_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotations_lead_fk" FOREIGN KEY ("company_id", "lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotations_sp_fk" FOREIGN KEY ("salesperson_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "sales_quotations_pl_fk" FOREIGN KEY ("company_id", "price_list_id") REFERENCES "price_lists"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotations_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotations_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_quotations_approver_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "sales_quotations_parent_fk" FOREIGN KEY ("parent_quotation_id") REFERENCES "sales_quotations"("id") ON DELETE NO ACTION
);
CREATE INDEX "sales_quotations_lookup_idx" ON "sales_quotations"("tenant_id", "company_id", "status");
CREATE INDEX "sales_quotations_customer_idx" ON "sales_quotations"("tenant_id", "customer_id");

CREATE TABLE "sales_quotation_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "quotation_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "tax_rate_id" UUID,
  "description" VARCHAR(300) NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "unit_price" DECIMAL(14,4) NOT NULL,
  "discount_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "net_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL DEFAULT 0,
  CONSTRAINT "sales_quotation_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_quotation_items_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_quotation_items_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_quotation_items_quote_fk" FOREIGN KEY ("company_id", "quotation_id") REFERENCES "sales_quotations"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_quotation_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotation_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_quotation_items_tax_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_quotation_items_idx" ON "sales_quotation_items"("quotation_id", "line_number");

CREATE TABLE "sales_orders" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "order_number" VARCHAR(48) NOT NULL,
  "quotation_id" UUID,
  "customer_id" UUID NOT NULL,
  "lead_id" UUID,
  "salesperson_user_id" UUID,
  "warehouse_id" UUID,
  "price_list_id" UUID,
  "status" "SalesOrderStatus" NOT NULL DEFAULT 'DRAFT',
  "order_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expected_delivery_date" TIMESTAMPTZ(6),
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "base_total_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "invoiced_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "paid_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "confirmed_at" TIMESTAMPTZ(6),
  "confirmed_by_user_id" UUID,
  "cancelled_at" TIMESTAMPTZ(6),
  "cancel_reason" VARCHAR(400),
  "linked_purchase_request_id" UUID,
  "shipping_address" VARCHAR(400),
  "notes" VARCHAR(1000),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_orders_num_uniq" UNIQUE ("company_id", "order_number"),
  CONSTRAINT "sales_orders_idem_uniq" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "sales_orders_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_orders_nonneg_chk" CHECK ("total_amount" >= 0 AND "exchange_rate" > 0),
  CONSTRAINT "sales_orders_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_orders_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_orders_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_orders_quote_fk" FOREIGN KEY ("company_id", "quotation_id") REFERENCES "sales_quotations"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_orders_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_orders_lead_fk" FOREIGN KEY ("company_id", "lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_orders_sp_fk" FOREIGN KEY ("salesperson_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "sales_orders_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_orders_pl_fk" FOREIGN KEY ("company_id", "price_list_id") REFERENCES "price_lists"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_orders_conf_fk" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "sales_orders_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_orders_pr_fk" FOREIGN KEY ("company_id", "linked_purchase_request_id") REFERENCES "purchase_requests"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_orders_lookup_idx" ON "sales_orders"("tenant_id", "company_id", "status", "order_date");
CREATE INDEX "sales_orders_customer_idx" ON "sales_orders"("tenant_id", "customer_id");

CREATE TABLE "sales_order_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "sales_order_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "tax_rate_id" UUID,
  "description" VARCHAR(300) NOT NULL,
  "ordered_quantity" DECIMAL(14,3) NOT NULL,
  "reserved_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "delivered_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "invoiced_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "returned_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "unit_price" DECIMAL(14,4) NOT NULL,
  "discount_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "net_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "stock_reservation_id" UUID,
  CONSTRAINT "sales_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_order_items_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_order_items_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_order_items_so_fk" FOREIGN KEY ("company_id", "sales_order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_order_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_order_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_order_items_tax_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_order_items_res_fk" FOREIGN KEY ("stock_reservation_id") REFERENCES "stock_reservations"("id") ON DELETE SET NULL
);
CREATE INDEX "sales_order_items_idx" ON "sales_order_items"("sales_order_id", "line_number");

CREATE TABLE "sales_deliveries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "delivery_number" VARCHAR(48) NOT NULL,
  "sales_order_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "status" "SalesDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "carrier_name" VARCHAR(120),
  "tracking_number" VARCHAR(120),
  "scheduled_date" TIMESTAMPTZ(6),
  "dispatched_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "total_cost_of_goods_sold" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "notes" VARCHAR(500),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_deliveries_num_uniq" UNIQUE ("company_id", "delivery_number"),
  CONSTRAINT "sales_deliveries_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_deliveries_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_deliveries_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_deliveries_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_deliveries_so_fk" FOREIGN KEY ("company_id", "sales_order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_deliveries_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_deliveries_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_deliveries_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "sales_deliveries_lookup_idx" ON "sales_deliveries"("tenant_id", "company_id", "status");
CREATE INDEX "sales_deliveries_so_idx" ON "sales_deliveries"("sales_order_id");

CREATE TABLE "sales_delivery_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "delivery_id" UUID NOT NULL,
  "sales_order_item_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "quantity" DECIMAL(14,3) NOT NULL,
  "lot_number" VARCHAR(64),
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "total_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  CONSTRAINT "sales_delivery_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_delivery_items_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_delivery_items_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_delivery_items_del_fk" FOREIGN KEY ("company_id", "delivery_id") REFERENCES "sales_deliveries"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_delivery_items_soi_fk" FOREIGN KEY ("company_id", "sales_order_item_id") REFERENCES "sales_order_items"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_delivery_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_delivery_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_delivery_items_idx" ON "sales_delivery_items"("delivery_id");

CREATE TABLE "sales_invoices" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "invoice_number" VARCHAR(48) NOT NULL,
  "sales_order_id" UUID,
  "customer_id" UUID NOT NULL,
  "status" "SalesInvoiceStatus" NOT NULL DEFAULT 'ISSUED',
  "issue_date" TIMESTAMPTZ(6) NOT NULL,
  "due_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(16,2) NOT NULL,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "base_total_amount" DECIMAL(16,2) NOT NULL,
  "cogs_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "paid_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "credited_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "balance_amount" DECIMAL(16,2) NOT NULL,
  "ar_invoice_id" UUID,
  "journal_entry_id" UUID,
  "notes" VARCHAR(500),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_invoices_num_uniq" UNIQUE ("company_id", "invoice_number"),
  CONSTRAINT "sales_invoices_idem_uniq" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "sales_invoices_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_invoices_nonneg_chk" CHECK ("total_amount" > 0 AND "balance_amount" >= 0 AND "paid_amount" >= 0 AND "credited_amount" >= 0),
  CONSTRAINT "sales_invoices_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_invoices_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_invoices_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoices_so_fk" FOREIGN KEY ("company_id", "sales_order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoices_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoices_ar_fk" FOREIGN KEY ("company_id", "ar_invoice_id") REFERENCES "ar_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoices_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoices_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "sales_invoices_lookup_idx" ON "sales_invoices"("tenant_id", "company_id", "status", "due_date");
CREATE INDEX "sales_invoices_cust_idx" ON "sales_invoices"("tenant_id", "customer_id");

CREATE TABLE "sales_invoice_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "sales_invoice_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "tax_rate_id" UUID,
  "description" VARCHAR(300) NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "unit_price" DECIMAL(14,4) NOT NULL,
  "discount_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "net_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "cogs_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  CONSTRAINT "sales_invoice_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_invoice_items_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_invoice_items_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_invoice_items_inv_fk" FOREIGN KEY ("company_id", "sales_invoice_id") REFERENCES "sales_invoices"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_invoice_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoice_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_invoice_items_tax_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_invoice_items_idx" ON "sales_invoice_items"("sales_invoice_id", "line_number");

CREATE TABLE "sales_payments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "receipt_number" VARCHAR(48) NOT NULL,
  "customer_id" UUID NOT NULL,
  "bank_account_id" UUID,
  "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
  "payment_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "amount" DECIMAL(16,2) NOT NULL,
  "base_amount" DECIMAL(16,2) NOT NULL,
  "unallocated_amount" DECIMAL(16,2) NOT NULL,
  "reference_number" VARCHAR(80),
  "notes" VARCHAR(400),
  "accounting_payment_id" UUID,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_payments_num_uniq" UNIQUE ("company_id", "receipt_number"),
  CONSTRAINT "sales_payments_idem_uniq" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "sales_payments_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_payments_pos_chk" CHECK ("amount" > 0 AND "unallocated_amount" >= 0),
  CONSTRAINT "sales_payments_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_payments_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_payments_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_payments_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_payments_bank_fk" FOREIGN KEY ("company_id", "bank_account_id") REFERENCES "bank_accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_payments_accpay_fk" FOREIGN KEY ("company_id", "accounting_payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_payments_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "sales_payments_idx" ON "sales_payments"("tenant_id", "company_id", "payment_date");

CREATE TABLE "sales_payment_allocations" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "sales_payment_id" UUID NOT NULL,
  "sales_invoice_id" UUID NOT NULL,
  "allocated_amount" DECIMAL(16,2) NOT NULL,
  "base_allocated_amount" DECIMAL(16,2) NOT NULL,
  "allocated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_payment_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_payment_allocations_pos_chk" CHECK ("allocated_amount" > 0),
  CONSTRAINT "sales_payment_allocations_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_payment_allocations_pay_fk" FOREIGN KEY ("company_id", "sales_payment_id") REFERENCES "sales_payments"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_payment_allocations_inv_fk" FOREIGN KEY ("company_id", "sales_invoice_id") REFERENCES "sales_invoices"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_payment_allocations_pay_idx" ON "sales_payment_allocations"("sales_payment_id");
CREATE INDEX "sales_payment_allocations_inv_idx" ON "sales_payment_allocations"("sales_invoice_id");

CREATE TABLE "sales_returns" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "return_number" VARCHAR(48) NOT NULL,
  "sales_order_id" UUID NOT NULL,
  "delivery_id" UUID,
  "sales_invoice_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "status" "SalesReturnStatus" NOT NULL DEFAULT 'REQUESTED',
  "return_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reason" VARCHAR(400) NOT NULL,
  "total_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_restock_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "journal_entry_id" UUID,
  "created_by_user_id" UUID NOT NULL,
  "received_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_returns_num_uniq" UNIQUE ("company_id", "return_number"),
  CONSTRAINT "sales_returns_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_returns_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_returns_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_returns_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_returns_so_fk" FOREIGN KEY ("company_id", "sales_order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_returns_del_fk" FOREIGN KEY ("company_id", "delivery_id") REFERENCES "sales_deliveries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_returns_inv_fk" FOREIGN KEY ("company_id", "sales_invoice_id") REFERENCES "sales_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_returns_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_returns_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_returns_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_returns_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "sales_returns_lookup_idx" ON "sales_returns"("tenant_id", "company_id", "status");

CREATE TABLE "sales_return_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "sales_return_id" UUID NOT NULL,
  "sales_order_item_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "quantity" DECIMAL(14,3) NOT NULL,
  "unit_price" DECIMAL(14,4) NOT NULL,
  "line_total" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "restockable" BOOLEAN NOT NULL DEFAULT true,
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "sales_return_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_return_items_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_return_items_ret_fk" FOREIGN KEY ("company_id", "sales_return_id") REFERENCES "sales_returns"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_return_items_soi_fk" FOREIGN KEY ("company_id", "sales_order_item_id") REFERENCES "sales_order_items"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_return_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_return_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_return_items_idx" ON "sales_return_items"("sales_return_id");

CREATE TABLE "sales_credit_notes" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "credit_note_number" VARCHAR(48) NOT NULL,
  "customer_id" UUID NOT NULL,
  "sales_invoice_id" UUID,
  "sales_return_id" UUID,
  "status" "SalesCreditNoteStatus" NOT NULL DEFAULT 'ISSUED',
  "issue_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(16,2) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "base_total_amount" DECIMAL(16,2) NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "ar_credit_note_id" UUID,
  "journal_entry_id" UUID,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_credit_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_credit_notes_num_uniq" UNIQUE ("company_id", "credit_note_number"),
  CONSTRAINT "sales_credit_notes_idem_uniq" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "sales_credit_notes_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_credit_notes_pos_chk" CHECK ("total_amount" > 0),
  CONSTRAINT "sales_credit_notes_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_credit_notes_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_credit_notes_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_notes_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_notes_inv_fk" FOREIGN KEY ("company_id", "sales_invoice_id") REFERENCES "sales_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_notes_ret_fk" FOREIGN KEY ("company_id", "sales_return_id") REFERENCES "sales_returns"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_notes_ar_fk" FOREIGN KEY ("company_id", "ar_credit_note_id") REFERENCES "ar_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_notes_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_notes_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "sales_credit_notes_idx" ON "sales_credit_notes"("tenant_id", "company_id", "issue_date");

CREATE TABLE "sales_credit_note_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "credit_note_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "tax_rate_id" UUID,
  "description" VARCHAR(300) NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "unit_price" DECIMAL(14,4) NOT NULL,
  "net_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL DEFAULT 0,
  CONSTRAINT "sales_credit_note_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_credit_note_items_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_credit_note_items_cn_fk" FOREIGN KEY ("company_id", "credit_note_id") REFERENCES "sales_credit_notes"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_credit_note_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_note_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_credit_note_items_tax_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "sales_credit_note_items_idx" ON "sales_credit_note_items"("credit_note_id");

CREATE TABLE "sales_refund_requests" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "refund_number" VARCHAR(48) NOT NULL,
  "customer_id" UUID NOT NULL,
  "sales_invoice_id" UUID,
  "credit_note_id" UUID,
  "bank_account_id" UUID,
  "status" "SalesRefundStatus" NOT NULL DEFAULT 'PENDING',
  "refund_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "amount" DECIMAL(16,2) NOT NULL,
  "base_amount" DECIMAL(16,2) NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "requested_by_user_id" UUID NOT NULL,
  "approved_by_user_id" UUID,
  "processed_at" TIMESTAMPTZ(6),
  "rejected_reason" VARCHAR(400),
  "accounting_payment_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_refund_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_refund_requests_num_uniq" UNIQUE ("company_id", "refund_number"),
  CONSTRAINT "sales_refund_requests_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "sales_refund_requests_pos_chk" CHECK ("amount" > 0),
  CONSTRAINT "sales_refund_requests_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_refund_requests_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_refund_requests_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_refund_requests_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_refund_requests_inv_fk" FOREIGN KEY ("company_id", "sales_invoice_id") REFERENCES "sales_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_refund_requests_cn_fk" FOREIGN KEY ("company_id", "credit_note_id") REFERENCES "sales_credit_notes"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_refund_requests_bank_fk" FOREIGN KEY ("company_id", "bank_account_id") REFERENCES "bank_accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_refund_requests_req_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_refund_requests_app_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "sales_refund_requests_idx" ON "sales_refund_requests"("tenant_id", "company_id", "status");

CREATE TABLE "sales_targets" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "user_id" UUID,
  "name" VARCHAR(140) NOT NULL,
  "period_start" TIMESTAMPTZ(6) NOT NULL,
  "period_end" TIMESTAMPTZ(6) NOT NULL,
  "target_amount" DECIMAL(16,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "notes" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_targets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_targets_amount_pos_chk" CHECK ("target_amount" > 0 AND "period_end" >= "period_start"),
  CONSTRAINT "sales_targets_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_targets_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_targets_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_targets_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "sales_targets_idx" ON "sales_targets"("tenant_id", "company_id", "period_start", "period_end");

CREATE TABLE "sales_commission_rules" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "rate_percent" DECIMAL(6,3) NOT NULL,
  "trigger_on" "SalesCommissionTrigger" NOT NULL DEFAULT 'ON_INVOICE',
  "min_target_attainment_percent" DECIMAL(6,2),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "sales_commission_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_commission_rules_code_uniq" UNIQUE ("company_id", "code"),
  CONSTRAINT "sales_commission_rules_rate_chk" CHECK ("rate_percent" > 0 AND "rate_percent" <= 100),
  CONSTRAINT "sales_commission_rules_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_commission_rules_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "sales_commission_rules_idx" ON "sales_commission_rules"("tenant_id", "company_id", "is_active");

CREATE TABLE "sales_commissions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "commission_number" VARCHAR(48) NOT NULL,
  "salesperson_user_id" UUID NOT NULL,
  "sales_order_id" UUID,
  "sales_invoice_id" UUID,
  "base_amount" DECIMAL(16,2) NOT NULL,
  "commission_rate_percent" DECIMAL(6,3) NOT NULL,
  "commission_amount" DECIMAL(16,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "status" "SalesCommissionStatus" NOT NULL DEFAULT 'ACCRUED',
  "bank_account_id" UUID,
  "accounting_commission_id" UUID,
  "calculated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paid_at" TIMESTAMPTZ(6),
  CONSTRAINT "sales_commissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_commissions_num_uniq" UNIQUE ("company_id", "commission_number"),
  CONSTRAINT "sales_commissions_pos_chk" CHECK ("commission_amount" >= 0),
  CONSTRAINT "sales_commissions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_commissions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "sales_commissions_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_commissions_sp_fk" FOREIGN KEY ("salesperson_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "sales_commissions_so_fk" FOREIGN KEY ("company_id", "sales_order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_commissions_inv_fk" FOREIGN KEY ("company_id", "sales_invoice_id") REFERENCES "sales_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_commissions_bank_fk" FOREIGN KEY ("company_id", "bank_account_id") REFERENCES "bank_accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "sales_commissions_acc_fk" FOREIGN KEY ("accounting_commission_id") REFERENCES "commission_records"("id") ON DELETE SET NULL
);
CREATE INDEX "sales_commissions_idx" ON "sales_commissions"("tenant_id", "company_id", "salesperson_user_id", "status");

CREATE TABLE "app_notifications" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "recipient_user_id" UUID,
  "category" "NotificationCategory" NOT NULL DEFAULT 'SALES',
  "event_type" VARCHAR(80) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "message" VARCHAR(600) NOT NULL,
  "resource_type" VARCHAR(64),
  "resource_id" VARCHAR(120),
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "read_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "app_notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "app_notifications_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "app_notifications_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "app_notifications_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "app_notifications_rec_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "app_notifications_idx" ON "app_notifications"("tenant_id", "company_id", "recipient_user_id", "is_read", "created_at");

-- Permissions for runtime role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salesflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "sales_quotations", "sales_quotation_items", "sales_orders", "sales_order_items",
      "sales_deliveries", "sales_delivery_items", "sales_invoices", "sales_invoice_items",
      "sales_payments", "sales_payment_allocations", "sales_returns", "sales_return_items",
      "sales_credit_notes", "sales_credit_note_items", "sales_refund_requests",
      "sales_targets", "sales_commission_rules", "sales_commissions", "app_notifications"
      TO salesflow_app;
  END IF;
END $$;

-- Row-Level Security Policies
DO $$
DECLARE
  t TEXT;
  tenant_company_branch_tables TEXT[] := ARRAY[
    'sales_quotations', 'sales_orders', 'sales_deliveries', 'sales_invoices',
    'sales_payments', 'sales_returns', 'sales_credit_notes',
    'sales_refund_requests', 'sales_targets', 'sales_commissions', 'app_notifications'
  ];
  tenant_company_tables TEXT[] := ARRAY['sales_commission_rules'];
  company_child_tables TEXT[] := ARRAY[
    'sales_quotation_items', 'sales_order_items', 'sales_delivery_items',
    'sales_invoice_items', 'sales_payment_allocations', 'sales_return_items',
    'sales_credit_note_items'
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
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
        )
      )
      WITH CHECK (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
        )
      )
    $p$, t || '_rls_policy', t);
  END LOOP;

  FOREACH t IN ARRAY company_child_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$
      CREATE POLICY %I ON %I FOR ALL TO salesflow_app
      USING (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
          AND EXISTS (
            SELECT 1 FROM "companies" c
            WHERE c."id" = %I."company_id"
              AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          )
        )
      )
      WITH CHECK (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
          AND EXISTS (
            SELECT 1 FROM "companies" c
            WHERE c."id" = %I."company_id"
              AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          )
        )
      )
    $p$, t || '_rls_policy', t, t, t);
  END LOOP;
END $$;
