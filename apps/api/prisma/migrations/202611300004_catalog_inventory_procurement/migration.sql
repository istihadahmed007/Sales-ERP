-- CreateEnum
CREATE TYPE "ProductItemType" AS ENUM ('STOCKED_GOOD', 'SERVICE', 'CONSUMABLE');
CREATE TYPE "WarehouseType" AS ENUM ('MAIN', 'BRANCH_STORE', 'TRANSIT', 'VIRTUAL');
CREATE TYPE "StockMovementType" AS ENUM (
  'OPENING_STOCK',
  'PURCHASE_RECEIPT',
  'SALE_ISSUE',
  'SALE_RETURN',
  'SUPPLIER_RETURN',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'COUNT_VARIANCE'
);
CREATE TYPE "StockAdjustmentReason" AS ENUM (
  'OPENING_BALANCE',
  'DAMAGE',
  'SHRINKAGE',
  'FOUND',
  'CORRECTION',
  'EXPIRY_WRITEOFF'
);
CREATE TYPE "StockReservationStatus" AS ENUM ('ACTIVE', 'RELEASED', 'FULFILLED', 'EXPIRED');
CREATE TYPE "StockTransferStatus" AS ENUM ('DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED');
CREATE TYPE "StockCountStatus" AS ENUM ('DRAFT', 'IN_PROGRESS', 'POSTED', 'CANCELLED');
CREATE TYPE "LowStockAlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');
CREATE TYPE "SerialStatus" AS ENUM ('IN_STOCK', 'RESERVED', 'IN_TRANSIT', 'SOLD', 'RETURNED_SUPPLIER', 'SCRAPPED');
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CONVERTED');
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');
CREATE TYPE "DomainEventStatus" AS ENUM ('PENDING', 'PUBLISHED', 'PROCESSED');

-- CreateTable product_categories
CREATE TABLE "product_categories" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "parent_id" UUID,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(300),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_categories_company_id_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "product_categories_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "product_categories_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "product_categories_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "product_categories_parent_fk" FOREIGN KEY ("company_id", "parent_id") REFERENCES "product_categories"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "product_categories_tenant_company_active_idx" ON "product_categories"("tenant_id", "company_id", "is_active");

-- CreateTable product_brands
CREATE TABLE "product_brands" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(300),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "product_brands_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_brands_company_id_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "product_brands_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "product_brands_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "product_brands_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "product_brands_tenant_company_active_idx" ON "product_brands"("tenant_id", "company_id", "is_active");

-- CreateTable tax_rates
CREATE TABLE "tax_rates" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "rate_percent" DECIMAL(6,3) NOT NULL,
  "is_compound" BOOLEAN NOT NULL DEFAULT false,
  "is_inclusive" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tax_rates_company_id_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "tax_rates_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "tax_rates_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "tax_rates_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "tax_rates_tenant_company_active_idx" ON "tax_rates"("tenant_id", "company_id", "is_active");

-- CreateTable products
CREATE TABLE "products" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "category_id" UUID,
  "brand_id" UUID,
  "tax_rate_id" UUID,
  "item_type" "ProductItemType" NOT NULL DEFAULT 'STOCKED_GOOD',
  "name" VARCHAR(160) NOT NULL,
  "sku" VARCHAR(64) NOT NULL,
  "barcode" VARCHAR(64),
  "description" VARCHAR(1000),
  "unit_of_measure" VARCHAR(24) NOT NULL DEFAULT 'EA',
  "has_variants" BOOLEAN NOT NULL DEFAULT false,
  "track_inventory" BOOLEAN NOT NULL DEFAULT true,
  "track_lots" BOOLEAN NOT NULL DEFAULT false,
  "track_serials" BOOLEAN NOT NULL DEFAULT false,
  "allow_negative_stock" BOOLEAN NOT NULL DEFAULT false,
  "reorder_level" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "reorder_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "cost_price" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "selling_price" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "products_company_id_sku_key" UNIQUE ("company_id", "sku"),
  CONSTRAINT "products_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "products_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "products_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "products_category_fk" FOREIGN KEY ("company_id", "category_id") REFERENCES "product_categories"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "products_brand_fk" FOREIGN KEY ("company_id", "brand_id") REFERENCES "product_brands"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "products_tax_rate_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "products_tenant_company_type_active_idx" ON "products"("tenant_id", "company_id", "item_type", "is_active");
CREATE INDEX "products_company_barcode_idx" ON "products"("company_id", "barcode");
CREATE INDEX "products_deleted_at_idx" ON "products"("deleted_at");

-- CreateTable product_variants
CREATE TABLE "product_variants" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "sku" VARCHAR(64) NOT NULL,
  "barcode" VARCHAR(64),
  "name" VARCHAR(160) NOT NULL,
  "attributes" JSONB NOT NULL DEFAULT '{}',
  "cost_price" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "selling_price" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "reorder_level" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_variants_company_id_sku_key" UNIQUE ("company_id", "sku"),
  CONSTRAINT "product_variants_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "product_variants_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "product_variants_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "product_variants_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE
);
CREATE INDEX "product_variants_company_product_idx" ON "product_variants"("company_id", "product_id");
CREATE INDEX "product_variants_company_barcode_idx" ON "product_variants"("company_id", "barcode");
CREATE INDEX "product_variants_deleted_at_idx" ON "product_variants"("deleted_at");

-- CreateTable price_lists & price_list_items
CREATE TABLE "price_lists" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "valid_from" TIMESTAMPTZ(6),
  "valid_to" TIMESTAMPTZ(6),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "price_lists_company_id_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "price_lists_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "price_lists_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "price_lists_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "price_lists_tenant_company_active_idx" ON "price_lists"("tenant_id", "company_id", "is_active");

CREATE TABLE "price_list_items" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "price_list_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "variant_key" VARCHAR(64) NOT NULL DEFAULT 'DEFAULT',
  "unit_price" DECIMAL(14,4) NOT NULL,
  "min_quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
  "discount_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "price_list_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "price_list_items_unique_tier" UNIQUE ("price_list_id", "product_id", "variant_key", "min_quantity"),
  CONSTRAINT "price_list_items_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "price_list_items_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "price_list_items_list_fk" FOREIGN KEY ("company_id", "price_list_id") REFERENCES "price_lists"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "price_list_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "price_list_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "price_list_items_company_product_idx" ON "price_list_items"("company_id", "product_id");

-- CreateTable warehouses
CREATE TABLE "warehouses" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "code" VARCHAR(32) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "warehouse_type" "WarehouseType" NOT NULL DEFAULT 'MAIN',
  "address_line1" VARCHAR(180),
  "city" VARCHAR(80),
  "country_code" VARCHAR(2) NOT NULL DEFAULT 'US',
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warehouses_company_id_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "warehouses_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "warehouses_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "warehouses_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "warehouses_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "warehouses_tenant_company_branch_idx" ON "warehouses"("tenant_id", "company_id", "branch_id", "is_active");
CREATE INDEX "warehouses_deleted_at_idx" ON "warehouses"("deleted_at");

-- CreateTable stock_balances
CREATE TABLE "stock_balances" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "variant_key" VARCHAR(64) NOT NULL DEFAULT 'DEFAULT',
  "quantity_on_hand" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "quantity_reserved" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "quantity_incoming" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "average_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "last_movement_at" TIMESTAMPTZ(6),
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_balances_unique_key" UNIQUE ("warehouse_id", "product_id", "variant_key"),
  CONSTRAINT "stock_balances_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "stock_balances_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_balances_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_balances_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_balances_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_balances_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "stock_balances_tenant_company_product_idx" ON "stock_balances"("tenant_id", "company_id", "product_id");

-- CreateTable inventory_lots & inventory_serials
CREATE TABLE "inventory_lots" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "variant_key" VARCHAR(64) NOT NULL DEFAULT 'DEFAULT',
  "lot_number" VARCHAR(80) NOT NULL,
  "expiry_date" TIMESTAMPTZ(6),
  "manufactured_at" TIMESTAMPTZ(6),
  "quantity_on_hand" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "quantity_reserved" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "inventory_lots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_lots_unique_key" UNIQUE ("warehouse_id", "product_id", "variant_key", "lot_number"),
  CONSTRAINT "inventory_lots_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "inventory_lots_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "inventory_lots_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "inventory_lots_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "inventory_lots_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "inventory_lots_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "inventory_lots_company_lot_idx" ON "inventory_lots"("company_id", "lot_number");
CREATE INDEX "inventory_lots_expiry_idx" ON "inventory_lots"("expiry_date");

CREATE TABLE "inventory_serials" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "variant_key" VARCHAR(64) NOT NULL DEFAULT 'DEFAULT',
  "serial_number" VARCHAR(120) NOT NULL,
  "lot_id" UUID,
  "current_warehouse_id" UUID,
  "status" "SerialStatus" NOT NULL DEFAULT 'IN_STOCK',
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "notes" VARCHAR(300),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "inventory_serials_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_serials_unique_key" UNIQUE ("company_id", "product_id", "serial_number"),
  CONSTRAINT "inventory_serials_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "inventory_serials_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "inventory_serials_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "inventory_serials_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "inventory_serials_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "inventory_serials_warehouse_fk" FOREIGN KEY ("company_id", "current_warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "inventory_serials_wh_status_idx" ON "inventory_serials"("company_id", "current_warehouse_id", "status");

-- CreateTable stock_movements & stock_reservations
CREATE TABLE "stock_movements" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "movement_type" "StockMovementType" NOT NULL,
  "quantity_delta" DECIMAL(14,3) NOT NULL,
  "before_on_hand" DECIMAL(14,3) NOT NULL,
  "after_on_hand" DECIMAL(14,3) NOT NULL,
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "total_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "reference_type" VARCHAR(64) NOT NULL,
  "reference_id" VARCHAR(120),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "notes" VARCHAR(500),
  "performed_by_user_id" UUID NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_movements_company_id_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "stock_movements_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_movements_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_movements_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_movements_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_movements_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_movements_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_movements_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_movements_user_fk" FOREIGN KEY ("performed_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "stock_movements_wh_occurred_idx" ON "stock_movements"("tenant_id", "company_id", "warehouse_id", "occurred_at");
CREATE INDEX "stock_movements_product_occurred_idx" ON "stock_movements"("company_id", "product_id", "occurred_at");
CREATE INDEX "stock_movements_ref_idx" ON "stock_movements"("reference_type", "reference_id");

CREATE TABLE "stock_reservations" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "quantity" DECIMAL(14,3) NOT NULL,
  "reference_type" VARCHAR(64) NOT NULL,
  "reference_id" VARCHAR(120) NOT NULL,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "status" "StockReservationStatus" NOT NULL DEFAULT 'ACTIVE',
  "expires_at" TIMESTAMPTZ(6),
  "released_at" TIMESTAMPTZ(6),
  "fulfilled_at" TIMESTAMPTZ(6),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_reservations_company_id_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "stock_reservations_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_reservations_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_reservations_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_reservations_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_reservations_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_reservations_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_reservations_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_reservations_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "stock_reservations_status_idx" ON "stock_reservations"("tenant_id", "company_id", "status");
CREATE INDEX "stock_reservations_ref_idx" ON "stock_reservations"("reference_type", "reference_id");

-- CreateTable stock_transfers, stock_adjustments, stock_counts, low_stock_alerts
CREATE TABLE "stock_transfers" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "transfer_number" VARCHAR(48) NOT NULL,
  "from_warehouse_id" UUID NOT NULL,
  "to_warehouse_id" UUID NOT NULL,
  "from_branch_id" UUID,
  "to_branch_id" UUID,
  "status" "StockTransferStatus" NOT NULL DEFAULT 'DRAFT',
  "notes" VARCHAR(500),
  "created_by_user_id" UUID NOT NULL,
  "dispatched_by_user_id" UUID,
  "dispatched_at" TIMESTAMPTZ(6),
  "received_by_user_id" UUID,
  "received_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_transfers_company_num_key" UNIQUE ("company_id", "transfer_number"),
  CONSTRAINT "stock_transfers_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "stock_transfers_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_transfers_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_transfers_from_wh_fk" FOREIGN KEY ("company_id", "from_warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_transfers_to_wh_fk" FOREIGN KEY ("company_id", "to_warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_transfers_from_br_fk" FOREIGN KEY ("company_id", "from_branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_transfers_to_br_fk" FOREIGN KEY ("company_id", "to_branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_transfers_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_transfers_dispatcher_fk" FOREIGN KEY ("dispatched_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "stock_transfers_receiver_fk" FOREIGN KEY ("received_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "stock_transfers_status_idx" ON "stock_transfers"("tenant_id", "company_id", "status");

CREATE TABLE "stock_transfer_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "transfer_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "quantity" DECIMAL(14,3) NOT NULL,
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_transfer_items_trf_fk" FOREIGN KEY ("company_id", "transfer_id") REFERENCES "stock_transfers"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_transfer_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_transfer_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_transfer_items_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "stock_transfer_items_trf_idx" ON "stock_transfer_items"("transfer_id");

CREATE TABLE "stock_adjustments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "adjustment_number" VARCHAR(48) NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "reason" "StockAdjustmentReason" NOT NULL,
  "notes" VARCHAR(500),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_adjustments_num_key" UNIQUE ("company_id", "adjustment_number"),
  CONSTRAINT "stock_adjustments_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "stock_adjustments_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "stock_adjustments_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_adjustments_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_adjustments_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_adjustments_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_adjustments_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "stock_adjustments_created_idx" ON "stock_adjustments"("tenant_id", "company_id", "created_at");

CREATE TABLE "stock_adjustment_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "adjustment_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "quantity_delta" DECIMAL(14,3) NOT NULL,
  "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "stock_adjustment_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_adjustment_items_adj_fk" FOREIGN KEY ("company_id", "adjustment_id") REFERENCES "stock_adjustments"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_adjustment_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_adjustment_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_adjustment_items_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "stock_adjustment_items_adj_idx" ON "stock_adjustment_items"("adjustment_id");

CREATE TABLE "stock_counts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "count_number" VARCHAR(48) NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "status" "StockCountStatus" NOT NULL DEFAULT 'DRAFT',
  "notes" VARCHAR(500),
  "started_at" TIMESTAMPTZ(6),
  "posted_at" TIMESTAMPTZ(6),
  "created_by_user_id" UUID NOT NULL,
  "posted_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_counts_num_key" UNIQUE ("company_id", "count_number"),
  CONSTRAINT "stock_counts_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "stock_counts_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_counts_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_counts_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_counts_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_counts_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "stock_counts_poster_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "stock_counts_status_idx" ON "stock_counts"("tenant_id", "company_id", "status");

CREATE TABLE "stock_count_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "stock_count_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "expected_quantity" DECIMAL(14,3) NOT NULL,
  "counted_quantity" DECIMAL(14,3) NOT NULL,
  "variance_quantity" DECIMAL(14,3) NOT NULL,
  CONSTRAINT "stock_count_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_count_items_cnt_fk" FOREIGN KEY ("company_id", "stock_count_id") REFERENCES "stock_counts"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_count_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "stock_count_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "stock_count_items_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "stock_count_items_cnt_idx" ON "stock_count_items"("stock_count_id");

CREATE TABLE "low_stock_alerts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "variant_key" VARCHAR(64) NOT NULL DEFAULT 'DEFAULT',
  "current_available" DECIMAL(14,3) NOT NULL,
  "reorder_level" DECIMAL(14,3) NOT NULL,
  "status" "LowStockAlertStatus" NOT NULL DEFAULT 'OPEN',
  "acknowledged_by_user_id" UUID,
  "acknowledged_at" TIMESTAMPTZ(6),
  "resolved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "low_stock_alerts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "low_stock_alerts_unique_key" UNIQUE ("warehouse_id", "product_id", "variant_key"),
  CONSTRAINT "low_stock_alerts_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "low_stock_alerts_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "low_stock_alerts_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "low_stock_alerts_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "low_stock_alerts_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "low_stock_alerts_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "low_stock_alerts_user_fk" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "low_stock_alerts_status_idx" ON "low_stock_alerts"("tenant_id", "company_id", "status");

-- CreateTable procurement
CREATE TABLE "purchase_requests" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "preferred_supplier_id" UUID,
  "request_number" VARCHAR(48) NOT NULL,
  "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'DRAFT',
  "needed_by_date" TIMESTAMPTZ(6),
  "notes" VARCHAR(500),
  "requested_by_user_id" UUID NOT NULL,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "rejected_by_user_id" UUID,
  "rejected_at" TIMESTAMPTZ(6),
  "rejection_reason" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_requests_num_key" UNIQUE ("company_id", "request_number"),
  CONSTRAINT "purchase_requests_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "purchase_requests_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "purchase_requests_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_requests_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_requests_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_requests_supplier_fk" FOREIGN KEY ("company_id", "preferred_supplier_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_requests_req_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "purchase_requests_app_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "purchase_requests_rej_fk" FOREIGN KEY ("rejected_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "purchase_requests_status_idx" ON "purchase_requests"("tenant_id", "company_id", "status");

CREATE TABLE "purchase_request_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "purchase_request_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "requested_quantity" DECIMAL(14,3) NOT NULL,
  "estimated_unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "notes" VARCHAR(300),
  CONSTRAINT "purchase_request_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_request_items_pr_fk" FOREIGN KEY ("company_id", "purchase_request_id") REFERENCES "purchase_requests"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_request_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_request_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "purchase_request_items_pr_idx" ON "purchase_request_items"("purchase_request_id");

CREATE TABLE "purchase_orders" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "purchase_request_id" UUID,
  "po_number" VARCHAR(48) NOT NULL,
  "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "expected_delivery_date" TIMESTAMPTZ(6),
  "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "grand_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "notes" VARCHAR(500),
  "created_by_user_id" UUID NOT NULL,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "issued_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_orders_num_key" UNIQUE ("company_id", "po_number"),
  CONSTRAINT "purchase_orders_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "purchase_orders_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "purchase_orders_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_orders_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_orders_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_orders_supplier_fk" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_orders_pr_fk" FOREIGN KEY ("company_id", "purchase_request_id") REFERENCES "purchase_requests"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_orders_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "purchase_orders_approver_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "purchase_orders_status_idx" ON "purchase_orders"("tenant_id", "company_id", "status");
CREATE INDEX "purchase_orders_supplier_idx" ON "purchase_orders"("company_id", "supplier_id");

CREATE TABLE "purchase_order_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "quantity_ordered" DECIMAL(14,3) NOT NULL,
  "quantity_received" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "quantity_returned" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "unit_cost" DECIMAL(14,4) NOT NULL,
  "tax_rate_percent" DECIMAL(6,3) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_order_items_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "purchase_order_items_po_fk" FOREIGN KEY ("company_id", "purchase_order_id") REFERENCES "purchase_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_order_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_order_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "purchase_order_items_po_idx" ON "purchase_order_items"("purchase_order_id");

CREATE TABLE "goods_receipts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "grn_number" VARCHAR(48) NOT NULL,
  "supplier_invoice_no" VARCHAR(80),
  "notes" VARCHAR(500),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "received_by_user_id" UUID NOT NULL,
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "goods_receipts_num_key" UNIQUE ("company_id", "grn_number"),
  CONSTRAINT "goods_receipts_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "goods_receipts_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "goods_receipts_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "goods_receipts_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "goods_receipts_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "goods_receipts_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "goods_receipts_po_fk" FOREIGN KEY ("company_id", "purchase_order_id") REFERENCES "purchase_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "goods_receipts_supplier_fk" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "goods_receipts_receiver_fk" FOREIGN KEY ("received_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "goods_receipts_po_idx" ON "goods_receipts"("tenant_id", "company_id", "purchase_order_id");

CREATE TABLE "goods_receipt_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "goods_receipt_id" UUID NOT NULL,
  "purchase_order_item_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "received_quantity" DECIMAL(14,3) NOT NULL,
  "unit_cost" DECIMAL(14,4) NOT NULL,
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "goods_receipt_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "goods_receipt_items_grn_fk" FOREIGN KEY ("company_id", "goods_receipt_id") REFERENCES "goods_receipts"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "goods_receipt_items_poi_fk" FOREIGN KEY ("company_id", "purchase_order_item_id") REFERENCES "purchase_order_items"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "goods_receipt_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "goods_receipt_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "goods_receipt_items_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "goods_receipt_items_grn_idx" ON "goods_receipt_items"("goods_receipt_id");

CREATE TABLE "purchase_returns" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "warehouse_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "goods_receipt_id" UUID,
  "supplier_id" UUID NOT NULL,
  "return_number" VARCHAR(48) NOT NULL,
  "reason" VARCHAR(180) NOT NULL,
  "notes" VARCHAR(500),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "returned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_returns_num_key" UNIQUE ("company_id", "return_number"),
  CONSTRAINT "purchase_returns_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "purchase_returns_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "purchase_returns_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "purchase_returns_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_returns_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_returns_warehouse_fk" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_returns_po_fk" FOREIGN KEY ("company_id", "purchase_order_id") REFERENCES "purchase_orders"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_returns_grn_fk" FOREIGN KEY ("company_id", "goods_receipt_id") REFERENCES "goods_receipts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_returns_supplier_fk" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_returns_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "purchase_returns_po_idx" ON "purchase_returns"("tenant_id", "company_id", "purchase_order_id");

CREATE TABLE "purchase_return_items" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "purchase_return_id" UUID NOT NULL,
  "purchase_order_item_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "lot_id" UUID,
  "returned_quantity" DECIMAL(14,3) NOT NULL,
  "unit_cost" DECIMAL(14,4) NOT NULL,
  "serial_numbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "purchase_return_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_return_items_ret_fk" FOREIGN KEY ("company_id", "purchase_return_id") REFERENCES "purchase_returns"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_return_items_poi_fk" FOREIGN KEY ("company_id", "purchase_order_item_id") REFERENCES "purchase_order_items"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_return_items_product_fk" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "purchase_return_items_variant_fk" FOREIGN KEY ("company_id", "variant_id") REFERENCES "product_variants"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "purchase_return_items_lot_fk" FOREIGN KEY ("company_id", "lot_id") REFERENCES "inventory_lots"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "purchase_return_items_ret_idx" ON "purchase_return_items"("purchase_return_id");

-- CreateTable domain_events (Transactional Outbox)
CREATE TABLE "domain_events" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "aggregate_type" VARCHAR(64) NOT NULL,
  "aggregate_id" VARCHAR(120) NOT NULL,
  "event_name" VARCHAR(96) NOT NULL,
  "event_version" VARCHAR(16) NOT NULL DEFAULT '1.0',
  "correlation_id" VARCHAR(64),
  "idempotency_key" VARCHAR(160),
  "payload" JSONB NOT NULL DEFAULT '{}',
  "status" "DomainEventStatus" NOT NULL DEFAULT 'PENDING',
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "published_at" TIMESTAMPTZ(6),
  CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "domain_events_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "domain_events_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "domain_events_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "domain_events_name_occurred_idx" ON "domain_events"("tenant_id", "company_id", "event_name", "occurred_at");
CREATE INDEX "domain_events_status_idx" ON "domain_events"("status", "occurred_at");

-- Grants and Row Level Security
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'product_categories', 'product_brands', 'tax_rates', 'products', 'product_variants',
    'price_lists', 'price_list_items', 'warehouses', 'stock_balances', 'inventory_lots',
    'inventory_serials', 'stock_movements', 'stock_reservations', 'stock_transfers',
    'stock_transfer_items', 'stock_adjustments', 'stock_adjustment_items', 'stock_counts',
    'stock_count_items', 'low_stock_alerts', 'purchase_requests', 'purchase_request_items',
    'purchase_orders', 'purchase_order_items', 'goods_receipts', 'goods_receipt_items',
    'purchase_returns', 'purchase_return_items', 'domain_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO salesflow_app;', tbl);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- Tenant + Company scoped RLS policies (tables with tenant_id & company_id)
DO $$
DECLARE
  tbl TEXT;
  tenant_company_tables TEXT[] := ARRAY[
    'product_categories', 'product_brands', 'tax_rates', 'products', 'product_variants',
    'price_lists', 'price_list_items', 'stock_balances', 'inventory_lots',
    'inventory_serials', 'domain_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_company_tables LOOP
    EXECUTE format($pol$
      CREATE POLICY "%1$s_isolation_policy" ON %1$I
      FOR ALL TO salesflow_app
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
      );
    $pol$, tbl);
  END LOOP;
END $$;

-- Company child line-item RLS policies (derive tenant_id via owning company)
DO $$
DECLARE
  tbl TEXT;
  child_item_tables TEXT[] := ARRAY[
    'stock_transfer_items', 'stock_adjustment_items', 'stock_count_items',
    'purchase_request_items', 'purchase_order_items', 'goods_receipt_items',
    'purchase_return_items'
  ];
BEGIN
  FOREACH tbl IN ARRAY child_item_tables LOOP
    EXECUTE format($pol$
      CREATE POLICY "%1$s_isolation_policy" ON %1$I
      FOR ALL TO salesflow_app
      USING (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
          AND EXISTS (
            SELECT 1 FROM "companies" c
            WHERE c."id" = %1$I."company_id"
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
            WHERE c."id" = %1$I."company_id"
              AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          )
        )
      );
    $pol$, tbl);
  END LOOP;
END $$;

-- Tenant + Company + Branch RLS policies for operational documents & ledger
DO $$
DECLARE
  tbl TEXT;
  branch_tables TEXT[] := ARRAY[
    'warehouses', 'stock_movements', 'stock_reservations', 'stock_adjustments',
    'stock_counts', 'low_stock_alerts', 'purchase_requests', 'purchase_orders',
    'goods_receipts', 'purchase_returns'
  ];
BEGIN
  FOREACH tbl IN ARRAY branch_tables LOOP
    EXECUTE format($pol$
      CREATE POLICY "%1$s_isolation_policy" ON %1$I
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
    $pol$, tbl);
  END LOOP;
END $$;

CREATE POLICY "stock_transfers_isolation_policy" ON "stock_transfers"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND (
        "app_current_setting"('app.current_branch_id') IS NULL
        OR "from_branch_id"::text = "app_current_setting"('app.current_branch_id')
        OR "to_branch_id"::text = "app_current_setting"('app.current_branch_id')
      )
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );
