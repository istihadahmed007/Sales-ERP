import { z } from 'zod';

export const SalesQuotationStatusValues = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'CONVERTED',
  'EXPIRED',
  'SUPERSEDED',
] as const;

export const SalesOrderStatusValues = [
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'INVOICED',
  'COMPLETED',
  'CANCELLED',
] as const;

export const SalesDeliveryStatusValues = [
  'PENDING',
  'PICKED',
  'PACKED',
  'DISPATCHED',
  'IN_TRANSIT',
  'DELIVERED',
  'CANCELLED',
] as const;

export const SalesInvoiceStatusValues = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'VOIDED',
] as const;

export const SalesCreditNoteStatusValues = ['DRAFT', 'ISSUED', 'APPLIED', 'VOIDED'] as const;

export const SalesRefundStatusValues = [
  'PENDING',
  'APPROVED',
  'PROCESSED',
  'REJECTED',
] as const;

export const SalesReturnStatusValues = [
  'REQUESTED',
  'RECEIVED',
  'COMPLETED',
  'REJECTED',
] as const;

export const SalesLineInputSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().optional(),
  taxRateId: z.string().uuid().optional(),
  description: z.string().max(300).optional(),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0).optional(),
  discountPercent: z.number().min(0).max(100).optional(),
});

export const CreateSalesQuotationSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  customerId: z.string().uuid(),
  leadId: z.string().uuid().optional(),
  salespersonUserId: z.string().uuid().optional(),
  priceListId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  issueDate: z.string().optional(),
  validUntil: z.string().min(1),
  currency: z.string().length(3).optional(),
  exchangeRate: z.number().positive().optional(),
  requiresApproval: z.boolean().optional(),
  termsAndConditions: z.string().max(2000).optional(),
  notes: z.string().max(1000).optional(),
  lines: z.array(SalesLineInputSchema).min(1),
});

export const CreateSalesOrderSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  quotationId: z.string().uuid().optional(),
  customerId: z.string().uuid(),
  leadId: z.string().uuid().optional(),
  salespersonUserId: z.string().uuid().optional(),
  priceListId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  orderDate: z.string().optional(),
  expectedDeliveryDate: z.string().optional(),
  currency: z.string().length(3).optional(),
  exchangeRate: z.number().positive().optional(),
  shippingAddress: z.string().max(400).optional(),
  notes: z.string().max(1000).optional(),
  lines: z.array(SalesLineInputSchema).min(1),
});

export const CreateSalesTargetSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  name: z.string().min(2).max(140),
  periodStart: z.string().min(1),
  periodEnd: z.string().min(1),
  targetAmount: z.number().positive(),
  currency: z.string().length(3).optional(),
  notes: z.string().max(400).optional(),
});
