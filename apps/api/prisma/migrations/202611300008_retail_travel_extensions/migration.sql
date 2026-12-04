-- ==============================================================================
-- SalesFlow ERP: Retail Extension & Travel Extension + RLS Policies
-- ==============================================================================

-- 1. Retail Enums
CREATE TYPE "CashierSessionStatus" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "RetailPromotionType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');
CREATE TYPE "RetailPaymentMethod" AS ENUM ('CASH', 'CARD', 'MOBILE_WALLET', 'BANK_TRANSFER');
CREATE TYPE "OnlineOrderStatus" AS ENUM ('PLACED', 'RESERVED', 'PICKING', 'PACKED', 'DISPATCHED', 'DELIVERED', 'CANCELLED');
CREATE TYPE "DeliveryAssignmentStatus" AS ENUM ('UNASSIGNED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED');
CREATE TYPE "RetailReturnSourceType" AS ENUM ('POS_SALE', 'ONLINE_ORDER');
CREATE TYPE "RetailReturnStatus" AS ENUM ('PROCESSED', 'REJECTED');
CREATE TYPE "LoyaltyTransactionType" AS ENUM ('EARN', 'REDEEM', 'ADJUST');

-- 2. Travel Enums
CREATE TYPE "TravelInquiryStatus" AS ENUM ('NEW', 'QUALIFIED', 'QUOTED', 'BOOKED', 'LOST');
CREATE TYPE "TravelPackageCategory" AS ENUM ('LEISURE', 'CORPORATE', 'UMRAH_HAJJ', 'HONEYMOON', 'ADVENTURE', 'VISA_ONLY');
CREATE TYPE "TravelQuotationStatus" AS ENUM ('DRAFT', 'APPROVED', 'REJECTED', 'CONVERTED', 'SUPERSEDED');
CREATE TYPE "TravelBookingStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'TICKETED', 'IN_TRAVEL', 'COMPLETED', 'CANCELLED');
CREATE TYPE "TravelSegmentStatus" AS ENUM ('RESERVED', 'CONFIRMED', 'TICKETED', 'CHECKED_IN', 'CANCELLED');
CREATE TYPE "TravelVisaStatus" AS ENUM ('DRAFT', 'DOCUMENTS_COLLECTED', 'SUBMITTED', 'BIOMETRICS_DONE', 'APPROVED', 'REJECTED', 'ISSUED');
CREATE TYPE "TravelDocumentType" AS ENUM ('PASSPORT', 'VISA', 'TICKET', 'HOTEL_VOUCHER', 'INSURANCE', 'NID', 'OTHER');
CREATE TYPE "TravelCostCategory" AS ENUM ('FLIGHT', 'HOTEL', 'VISA', 'TRANSPORT', 'TOUR_GUIDE', 'INSURANCE', 'OTHER');
CREATE TYPE "TravelInstallmentStatus" AS ENUM ('SCHEDULED', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED');
CREATE TYPE "TravelCommissionStatus" AS ENUM ('ACCRUED', 'PAID', 'CANCELLED');
CREATE TYPE "TravelSupplierType" AS ENUM ('AIRLINE', 'HOTEL', 'DMC', 'EMBASSY', 'TRANSPORT', 'INSURER');

-- 3. Retail Tables
CREATE TABLE "pos_terminals" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pos_terminals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pos_terminals_comp_code_uniq" UNIQUE ("company_id", "code"),
  CONSTRAINT "pos_terminals_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "pos_terminals_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "pos_terminals_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "pos_terminals_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "pos_terminals_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE RESTRICT
);
CREATE INDEX "pos_terminals_idx" ON "pos_terminals"("tenant_id", "company_id", "branch_id", "is_active");

CREATE TABLE "cashier_sessions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "terminal_id" UUID NOT NULL,
  "cashier_user_id" UUID NOT NULL,
  "closed_by_user_id" UUID,
  "session_number" VARCHAR(48) NOT NULL,
  "status" "CashierSessionStatus" NOT NULL DEFAULT 'OPEN',
  "opening_float" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "expected_cash" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "closing_counted_cash" DECIMAL(16,2),
  "cash_variance" DECIMAL(16,2),
  "total_sales_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_refund_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMPTZ(6),
  "notes" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cashier_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cashier_sessions_num_uniq" UNIQUE ("company_id", "session_number"),
  CONSTRAINT "cashier_sessions_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "cashier_sessions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "cashier_sessions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "cashier_sessions_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "cashier_sessions_term_fk" FOREIGN KEY ("company_id", "terminal_id") REFERENCES "pos_terminals"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cashier_sessions_cashier_fk" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "cashier_sessions_closer_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "cashier_sessions_idx" ON "cashier_sessions"("tenant_id", "company_id", "status", "opened_at");

CREATE TABLE "retail_promotions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "promotion_type" "RetailPromotionType" NOT NULL,
  "discount_value" DECIMAL(16,2) NOT NULL,
  "min_order_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "max_discount_amount" DECIMAL(16,2),
  "starts_at" TIMESTAMPTZ(6),
  "ends_at" TIMESTAMPTZ(6),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "usage_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "retail_promotions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "retail_promotions_code_uniq" UNIQUE ("company_id", "code"),
  CONSTRAINT "retail_promotions_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "retail_promotions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "retail_promotions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "retail_promotions_idx" ON "retail_promotions"("tenant_id", "company_id", "is_active");

CREATE TABLE "loyalty_programs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "points_per_currency" DECIMAL(10,4) NOT NULL DEFAULT 1,
  "currency_per_point" DECIMAL(10,4) NOT NULL DEFAULT 0.05,
  "min_redeem_points" INTEGER NOT NULL DEFAULT 10,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_programs_comp_uniq" UNIQUE ("company_id"),
  CONSTRAINT "loyalty_programs_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_programs_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);

CREATE TABLE "loyalty_accounts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "points_balance" INTEGER NOT NULL DEFAULT 0,
  "lifetime_earned" INTEGER NOT NULL DEFAULT 0,
  "lifetime_redeemed" INTEGER NOT NULL DEFAULT 0,
  "tier" VARCHAR(32) NOT NULL DEFAULT 'BRONZE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_accounts_cust_uniq" UNIQUE ("company_id", "customer_id"),
  CONSTRAINT "loyalty_accounts_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "loyalty_accounts_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_accounts_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_accounts_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE CASCADE
);
CREATE INDEX "loyalty_accounts_idx" ON "loyalty_accounts"("tenant_id", "company_id", "points_balance");

CREATE TABLE "loyalty_transactions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "loyalty_account_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "tx_type" "LoyaltyTransactionType" NOT NULL,
  "points" INTEGER NOT NULL,
  "balance_after" INTEGER NOT NULL,
  "source_type" VARCHAR(48),
  "source_id" UUID,
  "notes" VARCHAR(300),
  "created_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_transactions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_transactions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_transactions_acc_fk" FOREIGN KEY ("company_id", "loyalty_account_id") REFERENCES "loyalty_accounts"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_transactions_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "loyalty_transactions_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "loyalty_transactions_idx" ON "loyalty_transactions"("tenant_id", "company_id", "customer_id", "created_at");

CREATE TABLE "pos_sales" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "session_id" UUID NOT NULL,
  "cashier_user_id" UUID NOT NULL,
  "customer_id" UUID,
  "promotion_id" UUID,
  "receipt_number" VARCHAR(48) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "subtotal_amount" DECIMAL(16,2) NOT NULL,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "loyalty_discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "cogs_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "payment_method" "RetailPaymentMethod" NOT NULL DEFAULT 'CASH',
  "tendered_amount" DECIMAL(16,2) NOT NULL,
  "change_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "loyalty_points_earned" INTEGER NOT NULL DEFAULT 0,
  "loyalty_points_redeemed" INTEGER NOT NULL DEFAULT 0,
  "ar_invoice_id" UUID,
  "payment_id" UUID,
  "journal_entry_id" UUID,
  "notes" VARCHAR(400),
  "sold_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pos_sales_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pos_sales_receipt_uniq" UNIQUE ("company_id", "receipt_number"),
  CONSTRAINT "pos_sales_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "pos_sales_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "pos_sales_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "pos_sales_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "pos_sales_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "pos_sales_sess_fk" FOREIGN KEY ("company_id", "session_id") REFERENCES "cashier_sessions"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "pos_sales_cashier_fk" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "pos_sales_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "pos_sales_promo_fk" FOREIGN KEY ("company_id", "promotion_id") REFERENCES "retail_promotions"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "pos_sales_ar_fk" FOREIGN KEY ("company_id", "ar_invoice_id") REFERENCES "ar_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "pos_sales_pmt_fk" FOREIGN KEY ("company_id", "payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "pos_sales_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "pos_sales_idx" ON "pos_sales"("tenant_id", "company_id", "session_id", "sold_at");

CREATE TABLE "pos_sale_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "pos_sale_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "sku_snapshot" VARCHAR(64) NOT NULL,
  "barcode_snapshot" VARCHAR(64),
  "name_snapshot" VARCHAR(180) NOT NULL,
  "quantity" DECIMAL(16,4) NOT NULL,
  "unit_price" DECIMAL(16,4) NOT NULL,
  "tax_rate_percent" DECIMAL(6,3) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL,
  "unit_cost" DECIMAL(16,4) NOT NULL DEFAULT 0,
  "total_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  CONSTRAINT "pos_sale_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pos_sale_items_line_uniq" UNIQUE ("pos_sale_id", "line_number"),
  CONSTRAINT "pos_sale_items_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "pos_sale_items_sale_fk" FOREIGN KEY ("company_id", "pos_sale_id") REFERENCES "pos_sales"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "pos_sale_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "pos_sale_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "online_orders" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "promotion_id" UUID,
  "assigned_driver_user_id" UUID,
  "created_by_user_id" UUID NOT NULL,
  "order_number" VARCHAR(48) NOT NULL,
  "status" "OnlineOrderStatus" NOT NULL DEFAULT 'PLACED',
  "delivery_status" "DeliveryAssignmentStatus" NOT NULL DEFAULT 'UNASSIGNED',
  "shipping_address" VARCHAR(500) NOT NULL,
  "tracking_code" VARCHAR(80),
  "vehicle_info" VARCHAR(120),
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "subtotal_amount" DECIMAL(16,2) NOT NULL,
  "discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "loyalty_discount_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "cogs_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "paid_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "payment_method" "RetailPaymentMethod" NOT NULL DEFAULT 'CARD',
  "loyalty_points_earned" INTEGER NOT NULL DEFAULT 0,
  "loyalty_points_redeemed" INTEGER NOT NULL DEFAULT 0,
  "stock_reservation_id" UUID,
  "ar_invoice_id" UUID,
  "payment_id" UUID,
  "journal_entry_id" UUID,
  "placed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dispatched_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "notes" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "online_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "online_orders_num_uniq" UNIQUE ("company_id", "order_number"),
  CONSTRAINT "online_orders_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "online_orders_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "online_orders_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "online_orders_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "online_orders_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "online_orders_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "online_orders_promo_fk" FOREIGN KEY ("company_id", "promotion_id") REFERENCES "retail_promotions"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "online_orders_driver_fk" FOREIGN KEY ("assigned_driver_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "online_orders_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "online_orders_ar_fk" FOREIGN KEY ("company_id", "ar_invoice_id") REFERENCES "ar_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "online_orders_pmt_fk" FOREIGN KEY ("company_id", "payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "online_orders_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "online_orders_idx" ON "online_orders"("tenant_id", "company_id", "status", "placed_at");

CREATE TABLE "online_order_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "online_order_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "sku_snapshot" VARCHAR(64) NOT NULL,
  "name_snapshot" VARCHAR(180) NOT NULL,
  "quantity" DECIMAL(16,4) NOT NULL,
  "unit_price" DECIMAL(16,4) NOT NULL,
  "tax_rate_percent" DECIMAL(6,3) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL,
  "unit_cost" DECIMAL(16,4) NOT NULL DEFAULT 0,
  "total_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  CONSTRAINT "online_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "online_order_items_line_uniq" UNIQUE ("online_order_id", "line_number"),
  CONSTRAINT "online_order_items_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "online_order_items_ord_fk" FOREIGN KEY ("company_id", "online_order_id") REFERENCES "online_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "online_order_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "online_order_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "retail_returns" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "source_type" "RetailReturnSourceType" NOT NULL,
  "pos_sale_id" UUID,
  "online_order_id" UUID,
  "session_id" UUID,
  "customer_id" UUID,
  "created_by_user_id" UUID NOT NULL,
  "return_number" VARCHAR(48) NOT NULL,
  "status" "RetailReturnStatus" NOT NULL DEFAULT 'PROCESSED',
  "restock_items" BOOLEAN NOT NULL DEFAULT true,
  "refund_method" "RetailPaymentMethod" NOT NULL DEFAULT 'CASH',
  "reason" VARCHAR(300) NOT NULL,
  "subtotal_amount" DECIMAL(16,2) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_refund_amount" DECIMAL(16,2) NOT NULL,
  "restock_cost_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "payment_id" UUID,
  "journal_entry_id" UUID,
  "returned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "retail_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "retail_returns_num_uniq" UNIQUE ("company_id", "return_number"),
  CONSTRAINT "retail_returns_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "retail_returns_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "retail_returns_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "retail_returns_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "retail_returns_wh_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "retail_returns_sale_fk" FOREIGN KEY ("company_id", "pos_sale_id") REFERENCES "pos_sales"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "retail_returns_ord_fk" FOREIGN KEY ("company_id", "online_order_id") REFERENCES "online_orders"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "retail_returns_sess_fk" FOREIGN KEY ("company_id", "session_id") REFERENCES "cashier_sessions"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "retail_returns_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "retail_returns_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "retail_returns_pmt_fk" FOREIGN KEY ("company_id", "payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "retail_returns_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "retail_returns_idx" ON "retail_returns"("tenant_id", "company_id", "returned_at");

CREATE TABLE "retail_return_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "retail_return_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "quantity" DECIMAL(16,4) NOT NULL,
  "unit_price" DECIMAL(16,4) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(16,2) NOT NULL,
  "restockable" BOOLEAN NOT NULL DEFAULT true,
  "unit_cost" DECIMAL(16,4) NOT NULL DEFAULT 0,
  CONSTRAINT "retail_return_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "retail_return_items_line_uniq" UNIQUE ("retail_return_id", "line_number"),
  CONSTRAINT "retail_return_items_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "retail_return_items_ret_fk" FOREIGN KEY ("company_id", "retail_return_id") REFERENCES "retail_returns"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "retail_return_items_prod_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "retail_return_items_var_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);

-- 4. Travel Tables
CREATE TABLE "travel_inquiries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "customer_id" UUID,
  "crm_lead_id" UUID,
  "assigned_agent_user_id" UUID,
  "created_by_user_id" UUID NOT NULL,
  "inquiry_number" VARCHAR(48) NOT NULL,
  "status" "TravelInquiryStatus" NOT NULL DEFAULT 'NEW',
  "customer_name" VARCHAR(160) NOT NULL,
  "customer_email" VARCHAR(254),
  "customer_phone" VARCHAR(48),
  "destination" VARCHAR(160) NOT NULL,
  "departure_date" TIMESTAMPTZ(6),
  "return_date" TIMESTAMPTZ(6),
  "adults_count" INTEGER NOT NULL DEFAULT 1,
  "children_count" INTEGER NOT NULL DEFAULT 0,
  "estimated_budget" DECIMAL(16,2),
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "notes" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_inquiries_num_uniq" UNIQUE ("company_id", "inquiry_number"),
  CONSTRAINT "travel_inquiries_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_inquiries_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_inquiries_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_inquiries_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_inquiries_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_inquiries_lead_fk" FOREIGN KEY ("company_id", "crm_lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_inquiries_agent_fk" FOREIGN KEY ("assigned_agent_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "travel_inquiries_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "travel_inquiries_idx" ON "travel_inquiries"("tenant_id", "company_id", "status", "created_at");

CREATE TABLE "travel_packages" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(180) NOT NULL,
  "category" "TravelPackageCategory" NOT NULL DEFAULT 'LEISURE',
  "destination" VARCHAR(160) NOT NULL,
  "duration_days" INTEGER NOT NULL DEFAULT 5,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "base_price" DECIMAL(16,2) NOT NULL,
  "estimated_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "inclusions_json" JSONB NOT NULL DEFAULT '[]',
  "itinerary_template_json" JSONB NOT NULL DEFAULT '[]',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_packages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_packages_code_uniq" UNIQUE ("company_id", "code"),
  CONSTRAINT "travel_packages_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_packages_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_packages_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "travel_packages_idx" ON "travel_packages"("tenant_id", "company_id", "category", "is_active");

CREATE TABLE "travel_quotations" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "inquiry_id" UUID,
  "package_id" UUID,
  "customer_id" UUID NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "approved_by_user_id" UUID,
  "quotation_number" VARCHAR(48) NOT NULL,
  "revision_number" INTEGER NOT NULL DEFAULT 1,
  "status" "TravelQuotationStatus" NOT NULL DEFAULT 'DRAFT',
  "destination" VARCHAR(160) NOT NULL,
  "departure_date" TIMESTAMPTZ(6),
  "return_date" TIMESTAMPTZ(6),
  "traveler_count" INTEGER NOT NULL DEFAULT 1,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "selling_price" DECIMAL(16,2) NOT NULL,
  "estimated_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "line_items_json" JSONB NOT NULL DEFAULT '[]',
  "valid_until" TIMESTAMPTZ(6),
  "notes" VARCHAR(500),
  "approved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_quotations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_quotations_rev_uniq" UNIQUE ("company_id", "quotation_number", "revision_number"),
  CONSTRAINT "travel_quotations_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_quotations_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_quotations_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_quotations_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_quotations_inq_fk" FOREIGN KEY ("company_id", "inquiry_id") REFERENCES "travel_inquiries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_quotations_pkg_fk" FOREIGN KEY ("company_id", "package_id") REFERENCES "travel_packages"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_quotations_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "travel_quotations_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_quotations_approver_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "travel_quotations_idx" ON "travel_quotations"("tenant_id", "company_id", "status", "created_at");

CREATE TABLE "travel_bookings" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "inquiry_id" UUID,
  "package_id" UUID,
  "quotation_id" UUID,
  "customer_id" UUID NOT NULL,
  "agent_user_id" UUID,
  "created_by_user_id" UUID NOT NULL,
  "booking_number" VARCHAR(48) NOT NULL,
  "status" "TravelBookingStatus" NOT NULL DEFAULT 'DRAFT',
  "destination" VARCHAR(160) NOT NULL,
  "departure_date" TIMESTAMPTZ(6),
  "return_date" TIMESTAMPTZ(6),
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "total_selling_amount" DECIMAL(16,2) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_supplier_cost" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "gross_margin_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "paid_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "balance_due" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "ar_invoice_id" UUID,
  "journal_entry_id" UUID,
  "confirmed_at" TIMESTAMPTZ(6),
  "notes" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_bookings_num_uniq" UNIQUE ("company_id", "booking_number"),
  CONSTRAINT "travel_bookings_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_bookings_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_bookings_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_bookings_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_bookings_inq_fk" FOREIGN KEY ("company_id", "inquiry_id") REFERENCES "travel_inquiries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_bookings_pkg_fk" FOREIGN KEY ("company_id", "package_id") REFERENCES "travel_packages"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_bookings_qt_fk" FOREIGN KEY ("company_id", "quotation_id") REFERENCES "travel_quotations"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_bookings_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "travel_bookings_agent_fk" FOREIGN KEY ("agent_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "travel_bookings_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_bookings_ar_fk" FOREIGN KEY ("company_id", "ar_invoice_id") REFERENCES "ar_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_bookings_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "travel_bookings_idx" ON "travel_bookings"("tenant_id", "company_id", "status", "departure_date");

CREATE TABLE "travel_booking_passengers" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "full_name" VARCHAR(160) NOT NULL,
  "passenger_type" VARCHAR(24) NOT NULL DEFAULT 'ADULT',
  "passport_number" VARCHAR(48),
  "passport_expiry" TIMESTAMPTZ(6),
  "nationality" VARCHAR(64),
  "date_of_birth" TIMESTAMPTZ(6),
  "ticket_number" VARCHAR(64),
  "seat_preference" VARCHAR(32),
  "is_lead_passenger" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_booking_passengers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_booking_passengers_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_booking_passengers_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_booking_passengers_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE
);
CREATE INDEX "travel_booking_passengers_idx" ON "travel_booking_passengers"("booking_id");

CREATE TABLE "travel_flight_segments" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "airline_code" VARCHAR(16) NOT NULL,
  "flight_number" VARCHAR(32) NOT NULL,
  "pnr_code" VARCHAR(32),
  "origin_airport" VARCHAR(12) NOT NULL,
  "destination_airport" VARCHAR(12) NOT NULL,
  "departure_at" TIMESTAMPTZ(6) NOT NULL,
  "arrival_at" TIMESTAMPTZ(6) NOT NULL,
  "cabin_class" VARCHAR(32) NOT NULL DEFAULT 'ECONOMY',
  "status" "TravelSegmentStatus" NOT NULL DEFAULT 'RESERVED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_flight_segments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_flight_segments_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_flight_segments_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE
);
CREATE INDEX "travel_flight_segments_idx" ON "travel_flight_segments"("booking_id", "departure_at");

CREATE TABLE "travel_hotel_reservations" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "hotel_name" VARCHAR(180) NOT NULL,
  "city" VARCHAR(100) NOT NULL,
  "confirmation_number" VARCHAR(64),
  "check_in_date" TIMESTAMPTZ(6) NOT NULL,
  "check_out_date" TIMESTAMPTZ(6) NOT NULL,
  "room_type" VARCHAR(64) NOT NULL DEFAULT 'STANDARD',
  "room_count" INTEGER NOT NULL DEFAULT 1,
  "meal_plan" VARCHAR(48),
  "status" "TravelSegmentStatus" NOT NULL DEFAULT 'RESERVED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_hotel_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_hotel_reservations_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_hotel_reservations_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE
);
CREATE INDEX "travel_hotel_reservations_idx" ON "travel_hotel_reservations"("booking_id", "check_in_date");

CREATE TABLE "travel_supplier_bookings" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "supplier_type" "TravelSupplierType" NOT NULL,
  "confirmation_ref" VARCHAR(80) NOT NULL,
  "service_summary" VARCHAR(300) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "cost_amount" DECIMAL(16,2) NOT NULL,
  "status" "TravelSegmentStatus" NOT NULL DEFAULT 'RESERVED',
  "ap_bill_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_supplier_bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_supplier_bookings_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_supplier_bookings_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_supplier_bookings_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_supplier_bookings_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_supplier_bookings_sup_fk" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "travel_supplier_bookings_ap_fk" FOREIGN KEY ("company_id", "ap_bill_id") REFERENCES "ap_bills"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "travel_supplier_bookings_idx" ON "travel_supplier_bookings"("tenant_id", "company_id", "booking_id");

CREATE TABLE "travel_visa_cases" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "booking_id" UUID NOT NULL,
  "passenger_id" UUID,
  "customer_id" UUID NOT NULL,
  "assigned_agent_user_id" UUID,
  "case_number" VARCHAR(48) NOT NULL,
  "country" VARCHAR(100) NOT NULL,
  "visa_type" VARCHAR(80) NOT NULL,
  "embassy_name" VARCHAR(160),
  "application_ref" VARCHAR(80),
  "status" "TravelVisaStatus" NOT NULL DEFAULT 'DRAFT',
  "submitted_at" TIMESTAMPTZ(6),
  "appointment_at" TIMESTAMPTZ(6),
  "decision_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6),
  "notes" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_visa_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_visa_cases_num_uniq" UNIQUE ("company_id", "case_number"),
  CONSTRAINT "travel_visa_cases_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "travel_visa_cases_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_visa_cases_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_visa_cases_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_visa_cases_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_visa_cases_pax_fk" FOREIGN KEY ("company_id", "passenger_id") REFERENCES "travel_booking_passengers"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_visa_cases_cust_fk" FOREIGN KEY ("company_id", "customer_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "travel_visa_cases_agent_fk" FOREIGN KEY ("assigned_agent_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "travel_visa_cases_idx" ON "travel_visa_cases"("tenant_id", "company_id", "status", "booking_id");

CREATE TABLE "travel_documents" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "booking_id" UUID,
  "passenger_id" UUID,
  "visa_case_id" UUID,
  "uploaded_by_user_id" UUID NOT NULL,
  "document_type" "TravelDocumentType" NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "document_number" VARCHAR(80),
  "file_name" VARCHAR(200) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
  "file_size_bytes" INTEGER NOT NULL DEFAULT 0,
  "checksum_sha256" VARCHAR(128) NOT NULL,
  "storage_uri" VARCHAR(400) NOT NULL,
  "issued_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6),
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_documents_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_documents_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_documents_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_documents_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_documents_pax_fk" FOREIGN KEY ("company_id", "passenger_id") REFERENCES "travel_booking_passengers"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_documents_visa_fk" FOREIGN KEY ("company_id", "visa_case_id") REFERENCES "travel_visa_cases"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_documents_user_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "travel_documents_idx" ON "travel_documents"("tenant_id", "company_id", "booking_id", "document_type");

CREATE TABLE "travel_itinerary_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "day_number" INTEGER NOT NULL,
  "item_order" INTEGER NOT NULL DEFAULT 1,
  "title" VARCHAR(180) NOT NULL,
  "location" VARCHAR(140),
  "activity_time" VARCHAR(32),
  "description" VARCHAR(600),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_itinerary_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_itinerary_items_comp_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_itinerary_items_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE
);
CREATE INDEX "travel_itinerary_items_idx" ON "travel_itinerary_items"("booking_id", "day_number", "item_order");

CREATE TABLE "travel_cost_lines" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "supplier_id" UUID,
  "supplier_booking_id" UUID,
  "category" "TravelCostCategory" NOT NULL,
  "description" VARCHAR(240) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "cost_amount" DECIMAL(16,2) NOT NULL,
  "ap_bill_id" UUID,
  "incurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_cost_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_cost_lines_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_cost_lines_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_cost_lines_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_cost_lines_sup_fk" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_cost_lines_sb_fk" FOREIGN KEY ("company_id", "supplier_booking_id") REFERENCES "travel_supplier_bookings"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_cost_lines_ap_fk" FOREIGN KEY ("company_id", "ap_bill_id") REFERENCES "ap_bills"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "travel_cost_lines_idx" ON "travel_cost_lines"("tenant_id", "company_id", "booking_id");

CREATE TABLE "travel_agent_commissions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "booking_id" UUID NOT NULL,
  "agent_user_id" UUID NOT NULL,
  "base_amount" DECIMAL(16,2) NOT NULL,
  "rate_percent" DECIMAL(6,3) NOT NULL,
  "commission_amount" DECIMAL(16,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "status" "TravelCommissionStatus" NOT NULL DEFAULT 'ACCRUED',
  "accounting_commission_id" UUID,
  "calculated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paid_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_agent_commissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_agent_commissions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_agent_commissions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_agent_commissions_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_agent_commissions_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_agent_commissions_agent_fk" FOREIGN KEY ("agent_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_agent_commissions_acc_fk" FOREIGN KEY ("accounting_commission_id") REFERENCES "commission_records"("id") ON DELETE SET NULL
);
CREATE INDEX "travel_agent_commissions_idx" ON "travel_agent_commissions"("tenant_id", "company_id", "agent_user_id", "status");

CREATE TABLE "travel_payment_installments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "booking_id" UUID NOT NULL,
  "installment_number" INTEGER NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "due_date" TIMESTAMPTZ(6) NOT NULL,
  "amount_due" DECIMAL(16,2) NOT NULL,
  "amount_paid" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "status" "TravelInstallmentStatus" NOT NULL DEFAULT 'SCHEDULED',
  "payment_id" UUID,
  "paid_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "travel_payment_installments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "travel_payment_installments_num_uniq" UNIQUE ("booking_id", "installment_number"),
  CONSTRAINT "travel_payment_installments_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "travel_payment_installments_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_payment_installments_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "travel_payment_installments_bk_fk" FOREIGN KEY ("company_id", "booking_id") REFERENCES "travel_bookings"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "travel_payment_installments_pmt_fk" FOREIGN KEY ("company_id", "payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "travel_payment_installments_idx" ON "travel_payment_installments"("tenant_id", "company_id", "status", "due_date");

-- 5. Privileges & PostgreSQL Row-Level Security
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salesflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "pos_terminals", "cashier_sessions", "retail_promotions", "loyalty_programs",
      "loyalty_accounts", "loyalty_transactions", "pos_sales", "pos_sale_items",
      "online_orders", "online_order_items", "retail_returns", "retail_return_items",
      "travel_inquiries", "travel_packages", "travel_quotations", "travel_bookings",
      "travel_booking_passengers", "travel_flight_segments", "travel_hotel_reservations",
      "travel_supplier_bookings", "travel_visa_cases", "travel_documents",
      "travel_itinerary_items", "travel_cost_lines", "travel_agent_commissions",
      "travel_payment_installments"
      TO salesflow_app;
  END IF;
END $$;

DO $$
DECLARE
  t TEXT;
  tenant_company_branch_tables TEXT[] := ARRAY[
    'pos_terminals', 'cashier_sessions', 'pos_sales', 'online_orders', 'retail_returns',
    'travel_inquiries', 'travel_quotations', 'travel_bookings', 'travel_visa_cases',
    'travel_documents', 'travel_agent_commissions', 'travel_payment_installments'
  ];
  tenant_company_tables TEXT[] := ARRAY[
    'retail_promotions', 'loyalty_programs', 'loyalty_accounts', 'loyalty_transactions',
    'travel_packages', 'travel_supplier_bookings', 'travel_cost_lines'
  ];
  company_child_tables TEXT[] := ARRAY[
    'pos_sale_items', 'online_order_items', 'retail_return_items',
    'travel_booking_passengers', 'travel_flight_segments',
    'travel_hotel_reservations', 'travel_itinerary_items'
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
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
          AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
        )
      )
      WITH CHECK (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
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
          EXISTS (
            SELECT 1 FROM "companies" c
            WHERE c."id" = "company_id"
              AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          )
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
        )
      )
      WITH CHECK (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          EXISTS (
            SELECT 1 FROM "companies" c
            WHERE c."id" = "company_id"
              AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          )
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
        )
      )
    $p$, t || '_rls_policy', t);
  END LOOP;
END $$;
