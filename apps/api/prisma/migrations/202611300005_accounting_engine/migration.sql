-- Double-Entry Accounting, General Ledger, AR/AP, Banking & Reconciliation
-- Includes DB-level balance CHECK constraints, immutable GL & Audit triggers/RLS, and multi-tenant isolation

CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

CREATE TYPE "AccountSubType" AS ENUM (
  'CASH', 'BANK', 'ACCOUNTS_RECEIVABLE', 'INVENTORY_ASSET', 'INPUT_TAX_ASSET',
  'PREPAID_EXPENSE', 'FIXED_ASSET', 'OTHER_ASSET',
  'ACCOUNTS_PAYABLE', 'TAX_PAYABLE', 'GRNI_CLEARING', 'COMMISSIONS_PAYABLE',
  'DEFERRED_REVENUE', 'OTHER_LIABILITY',
  'OWNER_EQUITY', 'RETAINED_EARNINGS',
  'OPERATING_REVENUE', 'SALES_RETURNS', 'OTHER_REVENUE',
  'COGS', 'OPERATING_EXPENSE', 'COMMISSION_EXPENSE', 'INVENTORY_ADJUSTMENT',
  'FX_GAIN_LOSS', 'OTHER_EXPENSE'
);

CREATE TYPE "NormalBalance" AS ENUM ('DEBIT', 'CREDIT');

CREATE TYPE "CashFlowCategory" AS ENUM ('OPERATING', 'INVESTING', 'FINANCING', 'CASH_EQUIVALENT', 'NONE');

CREATE TYPE "FiscalPeriodStatus" AS ENUM ('OPEN', 'CLOSING', 'CLOSED', 'LOCKED');

CREATE TYPE "JournalEntryStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REVERSED', 'VOIDED');

CREATE TYPE "JournalSourceType" AS ENUM (
  'MANUAL', 'SALES', 'PURCHASE', 'PAYMENT', 'EXPENSE', 'INVENTORY',
  'REFUND', 'CREDIT_NOTE', 'COMMISSION', 'PERIOD_CLOSE', 'REVERSAL'
);

CREATE TYPE "PostingEventType" AS ENUM (
  'SALE_INVOICE', 'PURCHASE_BILL', 'PAYMENT_RECEIPT', 'PAYMENT_DISBURSEMENT',
  'EXPENSE_CLAIM', 'INVENTORY_RECEIPT', 'INVENTORY_ISSUE', 'INVENTORY_ADJUSTMENT',
  'CUSTOMER_REFUND', 'SUPPLIER_REFUND', 'CUSTOMER_CREDIT_NOTE', 'VENDOR_CREDIT_NOTE',
  'COMMISSION_ACCRUAL', 'COMMISSION_PAYOUT'
);

CREATE TYPE "ArApDocumentType" AS ENUM (
  'INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REFUND', 'EXPENSE_PAYABLE', 'COMMISSION_PAYABLE'
);

CREATE TYPE "ArApDocumentStatus" AS ENUM ('DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'VOIDED');

CREATE TYPE "PaymentDirection" AS ENUM ('INBOUND', 'OUTBOUND');

CREATE TYPE "PaymentType" AS ENUM (
  'CUSTOMER_RECEIPT', 'SUPPLIER_PAYMENT', 'EXPENSE_PAYMENT',
  'CUSTOMER_REFUND', 'SUPPLIER_REFUND', 'COMMISSION_PAYOUT'
);

CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'CASH', 'CARD', 'CHECK', 'MOBILE_MONEY');

CREATE TYPE "PaymentStatus" AS ENUM ('DRAFT', 'POSTED', 'REVERSED');

CREATE TYPE "BankStatementStatus" AS ENUM ('OPEN', 'RECONCILED');

CREATE TYPE "BankStatementLineStatus" AS ENUM ('UNMATCHED', 'MATCHED', 'ADJUSTED');

CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'POSTED', 'REJECTED');

CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'APPROVED', 'POSTED', 'PAID');

CREATE TABLE "accounts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "parent_id" UUID,
  "code" VARCHAR(24) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "account_type" "AccountType" NOT NULL,
  "account_sub_type" "AccountSubType" NOT NULL DEFAULT 'OTHER_ASSET',
  "normal_balance" "NormalBalance" NOT NULL,
  "cash_flow_category" "CashFlowCategory" NOT NULL DEFAULT 'OPERATING',
  "currency" VARCHAR(3),
  "allow_posting" BOOLEAN NOT NULL DEFAULT true,
  "is_system" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "description" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "accounts_company_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "accounts_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "accounts_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "accounts_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "accounts_parent_fk" FOREIGN KEY ("company_id", "parent_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE INDEX "accounts_type_active_idx" ON "accounts"("tenant_id", "company_id", "account_type", "is_active");

ALTER TABLE "tax_rates"
  ADD COLUMN "output_account_id" UUID,
  ADD COLUMN "input_account_id" UUID,
  ADD CONSTRAINT "tax_rates_output_acc_fk" FOREIGN KEY ("company_id", "output_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  ADD CONSTRAINT "tax_rates_input_acc_fk" FOREIGN KEY ("company_id", "input_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION;

CREATE TABLE "currency_exchange_rates" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "from_currency" VARCHAR(3) NOT NULL,
  "to_currency" VARCHAR(3) NOT NULL,
  "rate" DECIMAL(18,8) NOT NULL,
  "effective_date" TIMESTAMPTZ(6) NOT NULL,
  "source" VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "currency_exchange_rates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "currency_exchange_rates_uniq" UNIQUE ("company_id", "from_currency", "to_currency", "effective_date"),
  CONSTRAINT "currency_exchange_rates_pos_chk" CHECK ("rate" > 0),
  CONSTRAINT "currency_exchange_rates_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "currency_exchange_rates_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "currency_exchange_rates_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "currency_exchange_rates_lookup_idx" ON "currency_exchange_rates"("tenant_id", "company_id", "from_currency", "to_currency");

CREATE TABLE "fiscal_years" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(24) NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "start_date" TIMESTAMPTZ(6) NOT NULL,
  "end_date" TIMESTAMPTZ(6) NOT NULL,
  "status" "FiscalPeriodStatus" NOT NULL DEFAULT 'OPEN',
  "closed_at" TIMESTAMPTZ(6),
  "closed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "fiscal_years_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fiscal_years_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "fiscal_years_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "fiscal_years_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "fiscal_years_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "fiscal_years_closer_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE TABLE "fiscal_periods" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "fiscal_year_id" UUID NOT NULL,
  "period_number" SMALLINT NOT NULL,
  "code" VARCHAR(24) NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "start_date" TIMESTAMPTZ(6) NOT NULL,
  "end_date" TIMESTAMPTZ(6) NOT NULL,
  "status" "FiscalPeriodStatus" NOT NULL DEFAULT 'OPEN',
  "closing_journal_id" UUID,
  "closed_at" TIMESTAMPTZ(6),
  "closed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fiscal_periods_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "fiscal_periods_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "fiscal_periods_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "fiscal_periods_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "fiscal_periods_fy_fk" FOREIGN KEY ("company_id", "fiscal_year_id") REFERENCES "fiscal_years"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "fiscal_periods_closer_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "fiscal_periods_range_idx" ON "fiscal_periods"("tenant_id", "company_id", "status", "start_date", "end_date");

CREATE TABLE "journal_entries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "fiscal_period_id" UUID NOT NULL,
  "entry_number" VARCHAR(48) NOT NULL,
  "entry_date" TIMESTAMPTZ(6) NOT NULL,
  "posting_date" TIMESTAMPTZ(6),
  "source_type" "JournalSourceType" NOT NULL DEFAULT 'MANUAL',
  "source_id" VARCHAR(120),
  "reference_number" VARCHAR(80),
  "description" VARCHAR(500) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "total_debit" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_credit" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "base_total_debit" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "base_total_credit" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "requires_approval" BOOLEAN NOT NULL DEFAULT false,
  "status" "JournalEntryStatus" NOT NULL DEFAULT 'DRAFT',
  "is_reversal" BOOLEAN NOT NULL DEFAULT false,
  "reversed_entry_id" UUID,
  "reversal_of_entry_id" UUID,
  "rejected_reason" VARCHAR(400),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "posted_by_user_id" UUID,
  "posted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "journal_entries_num_key" UNIQUE ("company_id", "entry_number"),
  CONSTRAINT "journal_entries_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "journal_entries_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "journal_entries_rev_uniq" UNIQUE ("reversed_entry_id"),
  CONSTRAINT "journal_entries_revof_uniq" UNIQUE ("reversal_of_entry_id"),
  CONSTRAINT "journal_entries_balanced_chk" CHECK ("status" NOT IN ('POSTED', 'REVERSED') OR ("total_debit" = "total_credit" AND "base_total_debit" = "base_total_credit" AND "base_total_debit" > 0)),
  CONSTRAINT "journal_entries_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "journal_entries_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "journal_entries_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "journal_entries_period_fk" FOREIGN KEY ("company_id", "fiscal_period_id") REFERENCES "fiscal_periods"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "journal_entries_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "journal_entries_approver_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "journal_entries_poster_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "journal_entries_revof_fk" FOREIGN KEY ("reversal_of_entry_id") REFERENCES "journal_entries"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE INDEX "journal_entries_status_idx" ON "journal_entries"("tenant_id", "company_id", "status", "entry_date");

CREATE TABLE "journal_lines" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "journal_entry_id" UUID NOT NULL,
  "line_number" INTEGER NOT NULL,
  "account_id" UUID NOT NULL,
  "party_id" UUID,
  "tax_rate_id" UUID,
  "description" VARCHAR(300),
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "debit_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "credit_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "base_debit_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "base_credit_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "reconciled_at" TIMESTAMPTZ(6),
  "bank_statement_line_id" UUID,
  CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "journal_lines_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "journal_lines_dc_chk" CHECK ("debit_amount" >= 0 AND "credit_amount" >= 0 AND "base_debit_amount" >= 0 AND "base_credit_amount" >= 0 AND ("debit_amount" = 0 OR "credit_amount" = 0)),
  CONSTRAINT "journal_lines_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "journal_lines_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "journal_lines_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "journal_lines_acc_fk" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "journal_lines_party_fk" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "journal_lines_tax_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "journal_lines_je_idx" ON "journal_lines"("journal_entry_id", "line_number");
CREATE INDEX "journal_lines_acc_idx" ON "journal_lines"("company_id", "account_id");

CREATE TABLE "general_ledger_entries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "fiscal_period_id" UUID NOT NULL,
  "journal_entry_id" UUID NOT NULL,
  "journal_line_id" UUID NOT NULL,
  "account_id" UUID NOT NULL,
  "party_id" UUID,
  "entry_number" VARCHAR(48) NOT NULL,
  "posting_date" TIMESTAMPTZ(6) NOT NULL,
  "source_type" "JournalSourceType" NOT NULL,
  "source_id" VARCHAR(120),
  "currency" VARCHAR(3) NOT NULL,
  "exchange_rate" DECIMAL(18,8) NOT NULL,
  "debit_amount" DECIMAL(16,2) NOT NULL,
  "credit_amount" DECIMAL(16,2) NOT NULL,
  "base_debit_amount" DECIMAL(16,2) NOT NULL,
  "base_credit_amount" DECIMAL(16,2) NOT NULL,
  "signed_base_amount" DECIMAL(16,2) NOT NULL,
  "description" VARCHAR(300),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "general_ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "general_ledger_entries_line_key" UNIQUE ("journal_line_id"),
  CONSTRAINT "general_ledger_entries_comp_line_key" UNIQUE ("company_id", "journal_line_id"),
  CONSTRAINT "general_ledger_entries_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "general_ledger_entries_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "general_ledger_entries_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "general_ledger_entries_period_fk" FOREIGN KEY ("company_id", "fiscal_period_id") REFERENCES "fiscal_periods"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "general_ledger_entries_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "general_ledger_entries_jl_fk" FOREIGN KEY ("company_id", "journal_line_id") REFERENCES "journal_lines"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "general_ledger_entries_acc_fk" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "general_ledger_entries_party_fk" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "gl_account_date_idx" ON "general_ledger_entries"("tenant_id", "company_id", "account_id", "posting_date");

CREATE TABLE "accounting_posting_rules" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "event_type" "PostingEventType" NOT NULL,
  "debit_account_id" UUID NOT NULL,
  "credit_account_id" UUID NOT NULL,
  "tax_account_id" UUID,
  "secondary_debit_account_id" UUID,
  "secondary_credit_account_id" UUID,
  "require_approval" BOOLEAN NOT NULL DEFAULT false,
  "auto_post" BOOLEAN NOT NULL DEFAULT true,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "description" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "accounting_posting_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "accounting_posting_rules_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "accounting_posting_rules_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "accounting_posting_rules_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "accounting_posting_rules_dr_fk" FOREIGN KEY ("company_id", "debit_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "accounting_posting_rules_cr_fk" FOREIGN KEY ("company_id", "credit_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "accounting_posting_rules_tax_fk" FOREIGN KEY ("company_id", "tax_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "accounting_posting_rules_sdr_fk" FOREIGN KEY ("company_id", "secondary_debit_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "accounting_posting_rules_scr_fk" FOREIGN KEY ("company_id", "secondary_credit_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "ar_invoices" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "party_id" UUID NOT NULL,
  "document_type" "ArApDocumentType" NOT NULL DEFAULT 'INVOICE',
  "invoice_number" VARCHAR(48) NOT NULL,
  "reference_number" VARCHAR(80),
  "issue_date" TIMESTAMPTZ(6) NOT NULL,
  "due_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(16,2) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "base_total_amount" DECIMAL(16,2) NOT NULL,
  "paid_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "balance_amount" DECIMAL(16,2) NOT NULL,
  "status" "ArApDocumentStatus" NOT NULL DEFAULT 'OPEN',
  "journal_entry_id" UUID,
  "notes" VARCHAR(400),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "ar_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ar_invoices_num_key" UNIQUE ("company_id", "invoice_number"),
  CONSTRAINT "ar_invoices_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "ar_invoices_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "ar_invoices_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ar_invoices_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ar_invoices_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ar_invoices_party_fk" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ar_invoices_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "ar_invoices_aging_idx" ON "ar_invoices"("tenant_id", "company_id", "status", "due_date");

CREATE TABLE "ap_bills" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "party_id" UUID,
  "purchase_order_id" UUID,
  "goods_receipt_id" UUID,
  "document_type" "ArApDocumentType" NOT NULL DEFAULT 'INVOICE',
  "bill_number" VARCHAR(48) NOT NULL,
  "vendor_invoice_no" VARCHAR(80),
  "issue_date" TIMESTAMPTZ(6) NOT NULL,
  "due_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(16,2) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "base_total_amount" DECIMAL(16,2) NOT NULL,
  "paid_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "balance_amount" DECIMAL(16,2) NOT NULL,
  "status" "ArApDocumentStatus" NOT NULL DEFAULT 'OPEN',
  "journal_entry_id" UUID,
  "notes" VARCHAR(400),
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "ap_bills_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ap_bills_num_key" UNIQUE ("company_id", "bill_number"),
  CONSTRAINT "ap_bills_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "ap_bills_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "ap_bills_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ap_bills_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ap_bills_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ap_bills_party_fk" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ap_bills_po_fk" FOREIGN KEY ("company_id", "purchase_order_id") REFERENCES "purchase_orders"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ap_bills_grn_fk" FOREIGN KEY ("company_id", "goods_receipt_id") REFERENCES "goods_receipts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ap_bills_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "ap_bills_aging_idx" ON "ap_bills"("tenant_id", "company_id", "status", "due_date");

CREATE TABLE "bank_accounts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "gl_account_id" UUID NOT NULL,
  "code" VARCHAR(24) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "bank_name" VARCHAR(120) NOT NULL,
  "account_number_last4" VARCHAR(8) NOT NULL DEFAULT '0000',
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_reconciled_balance" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "last_reconciled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_accounts_code_key" UNIQUE ("company_id", "code"),
  CONSTRAINT "bank_accounts_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "bank_accounts_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "bank_accounts_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "bank_accounts_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "bank_accounts_gl_fk" FOREIGN KEY ("company_id", "gl_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "payments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "payment_number" VARCHAR(48) NOT NULL,
  "direction" "PaymentDirection" NOT NULL,
  "payment_type" "PaymentType" NOT NULL,
  "party_id" UUID,
  "bank_account_id" UUID NOT NULL,
  "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
  "payment_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "amount" DECIMAL(16,2) NOT NULL,
  "base_amount" DECIMAL(16,2) NOT NULL,
  "unallocated_amount" DECIMAL(16,2) NOT NULL,
  "reference_number" VARCHAR(80),
  "notes" VARCHAR(400),
  "status" "PaymentStatus" NOT NULL DEFAULT 'POSTED',
  "journal_entry_id" UUID,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payments_num_key" UNIQUE ("company_id", "payment_number"),
  CONSTRAINT "payments_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "payments_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "payments_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "payments_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "payments_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "payments_party_fk" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "payments_bank_fk" FOREIGN KEY ("company_id", "bank_account_id") REFERENCES "bank_accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "payments_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "payments_user_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE TABLE "payment_allocations" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "payment_id" UUID NOT NULL,
  "ar_invoice_id" UUID,
  "ap_bill_id" UUID,
  "allocated_amount" DECIMAL(16,2) NOT NULL,
  "base_allocated_amount" DECIMAL(16,2) NOT NULL,
  "fx_gain_loss" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "allocated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_allocations_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "payment_allocations_pay_fk" FOREIGN KEY ("company_id", "payment_id") REFERENCES "payments"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "payment_allocations_ar_fk" FOREIGN KEY ("company_id", "ar_invoice_id") REFERENCES "ar_invoices"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "payment_allocations_ap_fk" FOREIGN KEY ("company_id", "ap_bill_id") REFERENCES "ap_bills"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "bank_statements" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "bank_account_id" UUID NOT NULL,
  "statement_number" VARCHAR(48) NOT NULL,
  "statement_date" TIMESTAMPTZ(6) NOT NULL,
  "opening_balance" DECIMAL(16,2) NOT NULL,
  "closing_balance" DECIMAL(16,2) NOT NULL,
  "status" "BankStatementStatus" NOT NULL DEFAULT 'OPEN',
  "reconciled_by_user_id" UUID,
  "reconciled_at" TIMESTAMPTZ(6),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "bank_statements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_statements_num_key" UNIQUE ("company_id", "statement_number"),
  CONSTRAINT "bank_statements_company_id_id_key" UNIQUE ("company_id", "id"),
  CONSTRAINT "bank_statements_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "bank_statements_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "bank_statements_bank_fk" FOREIGN KEY ("company_id", "bank_account_id") REFERENCES "bank_accounts"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "bank_statements_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "bank_statements_reconciler_fk" FOREIGN KEY ("reconciled_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE TABLE "bank_statement_lines" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "bank_statement_id" UUID NOT NULL,
  "line_date" TIMESTAMPTZ(6) NOT NULL,
  "description" VARCHAR(300) NOT NULL,
  "reference" VARCHAR(80),
  "amount" DECIMAL(16,2) NOT NULL,
  "status" "BankStatementLineStatus" NOT NULL DEFAULT 'UNMATCHED',
  "matched_journal_line_id" UUID,
  "matched_payment_id" UUID,
  "adjustment_journal_id" UUID,
  "matched_at" TIMESTAMPTZ(6),
  CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_statement_lines_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE,
  CONSTRAINT "bank_statement_lines_stmt_fk" FOREIGN KEY ("company_id", "bank_statement_id") REFERENCES "bank_statements"("company_id", "id") ON DELETE CASCADE,
  CONSTRAINT "bank_statement_lines_jl_fk" FOREIGN KEY ("company_id", "matched_journal_line_id") REFERENCES "journal_lines"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "bank_statement_lines_pay_fk" FOREIGN KEY ("company_id", "matched_payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "bank_statement_lines_adj_fk" FOREIGN KEY ("company_id", "adjustment_journal_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "expenses" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "expense_number" VARCHAR(48) NOT NULL,
  "vendor_party_id" UUID,
  "submitted_by_user_id" UUID NOT NULL,
  "expense_account_id" UUID NOT NULL,
  "payment_bank_account_id" UUID,
  "tax_rate_id" UUID,
  "expense_date" TIMESTAMPTZ(6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "exchange_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "net_amount" DECIMAL(16,2) NOT NULL,
  "tax_amount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(16,2) NOT NULL,
  "base_total_amount" DECIMAL(16,2) NOT NULL,
  "description" VARCHAR(400) NOT NULL,
  "receipt_ref" VARCHAR(120),
  "status" "ExpenseStatus" NOT NULL DEFAULT 'SUBMITTED',
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "rejected_reason" VARCHAR(400),
  "ap_bill_id" UUID,
  "journal_entry_id" UUID,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "expenses_num_key" UNIQUE ("company_id", "expense_number"),
  CONSTRAINT "expenses_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "expenses_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "expenses_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "expenses_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "expenses_vendor_fk" FOREIGN KEY ("company_id", "vendor_party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "expenses_submitter_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "expenses_approver_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "expenses_acc_fk" FOREIGN KEY ("company_id", "expense_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "expenses_bank_fk" FOREIGN KEY ("company_id", "payment_bank_account_id") REFERENCES "bank_accounts"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "expenses_tax_fk" FOREIGN KEY ("company_id", "tax_rate_id") REFERENCES "tax_rates"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "expenses_ap_fk" FOREIGN KEY ("company_id", "ap_bill_id") REFERENCES "ap_bills"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "expenses_je_fk" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "commission_records" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "commission_number" VARCHAR(48) NOT NULL,
  "salesperson_user_id" UUID NOT NULL,
  "source_ref" VARCHAR(80) NOT NULL,
  "base_sales_amount" DECIMAL(16,2) NOT NULL,
  "commission_rate_percent" DECIMAL(6,3) NOT NULL,
  "commission_amount" DECIMAL(16,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
  "status" "CommissionStatus" NOT NULL DEFAULT 'POSTED',
  "ap_bill_id" UUID,
  "accrual_journal_id" UUID,
  "payout_payment_id" UUID,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "commission_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commission_records_num_key" UNIQUE ("company_id", "commission_number"),
  CONSTRAINT "commission_records_idem_key" UNIQUE ("company_id", "idempotency_key"),
  CONSTRAINT "commission_records_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "commission_records_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "commission_records_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "commission_records_sp_fk" FOREIGN KEY ("salesperson_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "commission_records_ap_fk" FOREIGN KEY ("company_id", "ap_bill_id") REFERENCES "ap_bills"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "commission_records_je_fk" FOREIGN KEY ("company_id", "accrual_journal_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "commission_records_pay_fk" FOREIGN KEY ("company_id", "payout_payment_id") REFERENCES "payments"("company_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "financial_audit_logs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "actor_user_id" UUID NOT NULL,
  "action" VARCHAR(80) NOT NULL,
  "entity_type" VARCHAR(64) NOT NULL,
  "entity_id" VARCHAR(120) NOT NULL,
  "before_state" JSONB,
  "after_state" JSONB,
  "correlation_id" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "financial_audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "financial_audit_logs_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "financial_audit_logs_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "financial_audit_logs_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "financial_audit_logs_actor_fk" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "financial_audit_logs_idx" ON "financial_audit_logs"("tenant_id", "company_id", "created_at");

-- Grants to runtime non-superuser role
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "accounts", "currency_exchange_rates", "fiscal_years", "fiscal_periods",
  "journal_entries", "journal_lines", "accounting_posting_rules",
  "ar_invoices", "ap_bills", "bank_accounts", "payments", "payment_allocations",
  "bank_statements", "bank_statement_lines", "expenses", "commission_records"
TO salesflow_app;

-- Strictly append-only grants for General Ledger & Financial Audit Logs
GRANT SELECT, INSERT ON "general_ledger_entries", "financial_audit_logs" TO salesflow_app;

-- Enable & Force Row-Level Security on all accounting tables
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accounts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "currency_exchange_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "currency_exchange_rates" FORCE ROW LEVEL SECURITY;
ALTER TABLE "fiscal_years" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fiscal_years" FORCE ROW LEVEL SECURITY;
ALTER TABLE "fiscal_periods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fiscal_periods" FORCE ROW LEVEL SECURITY;
ALTER TABLE "journal_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "journal_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "journal_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "journal_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "general_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "general_ledger_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "accounting_posting_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accounting_posting_rules" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ar_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ar_invoices" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ap_bills" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ap_bills" FORCE ROW LEVEL SECURITY;
ALTER TABLE "bank_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_accounts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "bank_statements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_statements" FORCE ROW LEVEL SECURITY;
ALTER TABLE "bank_statement_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_statement_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "expenses" FORCE ROW LEVEL SECURITY;
ALTER TABLE "commission_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commission_records" FORCE ROW LEVEL SECURITY;
ALTER TABLE "financial_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "financial_audit_logs" FORCE ROW LEVEL SECURITY;

-- Standard tenant + company RLS policies
DO $$
DECLARE
  tbl TEXT;
  tc_tables TEXT[] := ARRAY[
    'accounts', 'currency_exchange_rates', 'fiscal_years', 'fiscal_periods',
    'accounting_posting_rules', 'bank_statements'
  ];
BEGIN
  FOREACH tbl IN ARRAY tc_tables LOOP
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

-- Branch-aware subledger & document RLS policies
DO $$
DECLARE
  tbl TEXT;
  branch_docs TEXT[] := ARRAY[
    'ar_invoices', 'ap_bills', 'bank_accounts', 'payments', 'expenses', 'commission_records'
  ];
BEGIN
  FOREACH tbl IN ARRAY branch_docs LOOP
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

-- Child tables (payment_allocations, bank_statement_lines) scoped via company -> tenant
DO $$
DECLARE
  tbl TEXT;
  child_tbls TEXT[] := ARRAY['payment_allocations', 'bank_statement_lines'];
BEGIN
  FOREACH tbl IN ARRAY child_tbls LOOP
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

-- Journal Entries RLS with immutability for posted/reversed journals
CREATE POLICY "journal_entries_select_policy" ON "journal_entries"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
    )
  );

CREATE POLICY "journal_entries_insert_policy" ON "journal_entries"
  FOR INSERT TO salesflow_app
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

CREATE POLICY "journal_entries_update_policy" ON "journal_entries"
  FOR UPDATE TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND "status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED')
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

CREATE POLICY "journal_entries_delete_policy" ON "journal_entries"
  FOR DELETE TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND "status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'VOIDED')
    )
  );

-- Journal Lines RLS
CREATE POLICY "journal_lines_isolation_policy" ON "journal_lines"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND EXISTS (
        SELECT 1 FROM "companies" c
        WHERE c."id" = "journal_lines"."company_id"
          AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      )
    )
  );

CREATE POLICY "journal_lines_insert_policy" ON "journal_lines"
  FOR INSERT TO salesflow_app
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR EXISTS (
      SELECT 1 FROM "companies" c
      WHERE c."id" = "journal_lines"."company_id"
        AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
    )
  );

CREATE POLICY "journal_lines_update_policy" ON "journal_lines"
  FOR UPDATE TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND EXISTS (
        SELECT 1 FROM "companies" c
        WHERE c."id" = "journal_lines"."company_id"
          AND c."tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      )
    )
  );

-- Append-only General Ledger & Financial Audit Logs (no UPDATE or DELETE RLS policies)
CREATE POLICY "general_ledger_select_policy" ON "general_ledger_entries"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
    )
  );

CREATE POLICY "general_ledger_insert_policy" ON "general_ledger_entries"
  FOR INSERT TO salesflow_app
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

CREATE POLICY "financial_audit_select_policy" ON "financial_audit_logs"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

CREATE POLICY "financial_audit_insert_policy" ON "financial_audit_logs"
  FOR INSERT TO salesflow_app
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

-- Database trigger reinforcing immutability of POSTED journals
CREATE OR REPLACE FUNCTION "prevent_posted_journal_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status IN ('POSTED', 'REVERSED') THEN
    RAISE EXCEPTION 'Posted or reversed journal entries are immutable and cannot be deleted';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'REVERSED' THEN
      RAISE EXCEPTION 'Reversed journal entries cannot be modified';
    END IF;
    IF OLD.status = 'POSTED' AND NOT (
      NEW.status = 'REVERSED'
      AND NEW.total_debit = OLD.total_debit
      AND NEW.total_credit = OLD.total_credit
      AND NEW.base_total_debit = OLD.base_total_debit
      AND NEW.base_total_credit = OLD.base_total_credit
      AND NEW.fiscal_period_id = OLD.fiscal_period_id
    ) THEN
      RAISE EXCEPTION 'Posted journal entry % cannot be altered; issue a reversal entry instead', OLD.entry_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_entries_immutable_trg"
  BEFORE UPDATE OR DELETE ON "journal_entries"
  FOR EACH ROW EXECUTE FUNCTION "prevent_posted_journal_mutation"();

CREATE OR REPLACE FUNCTION "prevent_posted_journal_line_mutation"()
RETURNS TRIGGER AS $$
DECLARE
  parent_status "JournalEntryStatus";
BEGIN
  SELECT status INTO parent_status FROM "journal_entries" WHERE id = COALESCE(OLD.journal_entry_id, NEW.journal_entry_id);
  IF parent_status IN ('POSTED', 'REVERSED') THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Cannot delete lines from posted journal entry';
    END IF;
    IF TG_OP = 'UPDATE' AND (
      NEW.account_id <> OLD.account_id
      OR NEW.debit_amount <> OLD.debit_amount
      OR NEW.credit_amount <> OLD.credit_amount
      OR NEW.base_debit_amount <> OLD.base_debit_amount
      OR NEW.base_credit_amount <> OLD.base_credit_amount
    ) THEN
      RAISE EXCEPTION 'Cannot alter financial amounts or accounts on a posted journal line';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_lines_immutable_trg"
  BEFORE UPDATE OR DELETE ON "journal_lines"
  FOR EACH ROW EXECUTE FUNCTION "prevent_posted_journal_line_mutation"();
