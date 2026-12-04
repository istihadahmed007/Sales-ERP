import { z } from 'zod';
import { CurrencyCodeSchema, UuidSchema } from './common';

export const AccountTypeValues = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] as const;
export const AccountTypeSchema = z.enum(AccountTypeValues);

export const NormalBalanceValues = ['DEBIT', 'CREDIT'] as const;
export const NormalBalanceSchema = z.enum(NormalBalanceValues);

export const CashFlowCategoryValues = [
  'OPERATING',
  'INVESTING',
  'FINANCING',
  'CASH_EQUIVALENT',
  'NONE',
] as const;
export const CashFlowCategorySchema = z.enum(CashFlowCategoryValues);

export const FiscalPeriodStatusValues = ['OPEN', 'CLOSING', 'CLOSED', 'LOCKED'] as const;
export const FiscalPeriodStatusSchema = z.enum(FiscalPeriodStatusValues);

export const JournalEntryStatusValues = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'POSTED',
  'REVERSED',
  'VOIDED',
] as const;
export const JournalEntryStatusSchema = z.enum(JournalEntryStatusValues);

export const JournalSourceTypeValues = [
  'MANUAL',
  'SALES',
  'PURCHASE',
  'PAYMENT',
  'EXPENSE',
  'INVENTORY',
  'REFUND',
  'CREDIT_NOTE',
  'COMMISSION',
  'PERIOD_CLOSE',
  'REVERSAL',
] as const;
export const JournalSourceTypeSchema = z.enum(JournalSourceTypeValues);

export const PostingEventTypeValues = [
  'SALE_INVOICE',
  'PURCHASE_BILL',
  'PAYMENT_RECEIPT',
  'PAYMENT_DISBURSEMENT',
  'EXPENSE_CLAIM',
  'INVENTORY_RECEIPT',
  'INVENTORY_ISSUE',
  'INVENTORY_ADJUSTMENT',
  'CUSTOMER_REFUND',
  'SUPPLIER_REFUND',
  'CUSTOMER_CREDIT_NOTE',
  'VENDOR_CREDIT_NOTE',
  'COMMISSION_ACCRUAL',
  'COMMISSION_PAYOUT',
] as const;
export const PostingEventTypeSchema = z.enum(PostingEventTypeValues);

export const CreateAccountSchema = z.object({
  companyId: UuidSchema,
  parentId: UuidSchema.optional(),
  code: z.string().trim().min(2).max(24),
  name: z.string().trim().min(2).max(160),
  accountType: AccountTypeSchema,
  normalBalance: NormalBalanceSchema,
  cashFlowCategory: CashFlowCategorySchema.default('OPERATING'),
  currency: CurrencyCodeSchema.optional(),
  allowPosting: z.boolean().default(true),
  description: z.string().trim().max(400).optional(),
});

export const JournalLineInputSchema = z.object({
  accountId: UuidSchema,
  partyId: UuidSchema.optional(),
  description: z.string().trim().max(300).optional(),
  debitAmount: z.coerce.number().min(0).default(0),
  creditAmount: z.coerce.number().min(0).default(0),
});

export const CreateJournalEntrySchema = z.object({
  companyId: UuidSchema,
  branchId: UuidSchema.optional(),
  entryDate: z.string().min(4),
  sourceType: JournalSourceTypeSchema.default('MANUAL'),
  description: z.string().trim().min(2).max(500),
  currency: CurrencyCodeSchema.default('USD'),
  exchangeRate: z.coerce.number().positive().optional(),
  requiresApproval: z.boolean().default(false),
  postImmediately: z.boolean().default(false),
  lines: z.array(JournalLineInputSchema).min(2),
});
