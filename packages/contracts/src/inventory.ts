import { z } from 'zod';
import { CurrencyCodeSchema, UuidSchema } from './common';

export const ProductItemTypeValues = ['STOCKED_GOOD', 'SERVICE', 'CONSUMABLE'] as const;
export const ProductItemTypeSchema = z.enum(ProductItemTypeValues);

export const WarehouseTypeValues = ['MAIN', 'BRANCH_STORE', 'TRANSIT', 'VIRTUAL'] as const;
export const WarehouseTypeSchema = z.enum(WarehouseTypeValues);

export const StockMovementTypeValues = [
  'OPENING_STOCK',
  'PURCHASE_RECEIPT',
  'SALE_ISSUE',
  'SALE_RETURN',
  'SUPPLIER_RETURN',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'COUNT_VARIANCE',
] as const;
export const StockMovementTypeSchema = z.enum(StockMovementTypeValues);

export const StockAdjustmentReasonValues = [
  'OPENING_BALANCE',
  'DAMAGE',
  'SHRINKAGE',
  'FOUND',
  'CORRECTION',
  'EXPIRY_WRITEOFF',
] as const;
export const StockAdjustmentReasonSchema = z.enum(StockAdjustmentReasonValues);

export const StockReservationStatusValues = [
  'ACTIVE',
  'RELEASED',
  'FULFILLED',
  'EXPIRED',
] as const;
export const StockReservationStatusSchema = z.enum(StockReservationStatusValues);

export const StockTransferStatusValues = ['DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'] as const;
export const StockTransferStatusSchema = z.enum(StockTransferStatusValues);

export const StockCountStatusValues = ['DRAFT', 'IN_PROGRESS', 'POSTED', 'CANCELLED'] as const;
export const StockCountStatusSchema = z.enum(StockCountStatusValues);

export const PurchaseRequestStatusValues = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'CONVERTED',
] as const;
export const PurchaseRequestStatusSchema = z.enum(PurchaseRequestStatusValues);

export const PurchaseOrderStatusValues = [
  'DRAFT',
  'APPROVED',
  'ISSUED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;
export const PurchaseOrderStatusSchema = z.enum(PurchaseOrderStatusValues);

export const SerialStatusValues = [
  'IN_STOCK',
  'RESERVED',
  'IN_TRANSIT',
  'SOLD',
  'RETURNED_SUPPLIER',
  'SCRAPPED',
] as const;
export const SerialStatusSchema = z.enum(SerialStatusValues);

export const CreateProductSchema = z.object({
  companyId: UuidSchema,
  categoryId: UuidSchema.optional(),
  brandId: UuidSchema.optional(),
  taxRateId: UuidSchema.optional(),
  itemType: ProductItemTypeSchema.default('STOCKED_GOOD'),
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().toUpperCase().min(2).max(64),
  barcode: z.string().trim().max(64).optional(),
  unitOfMeasure: z.string().trim().toUpperCase().min(1).max(24).default('EA'),
  costPrice: z.coerce.number().min(0).default(0),
  sellingPrice: z.coerce.number().min(0).default(0),
  currency: CurrencyCodeSchema.default('USD'),
  reorderLevel: z.coerce.number().min(0).default(0),
  reorderQuantity: z.coerce.number().min(0).default(0),
  hasVariants: z.boolean().default(false),
  trackInventory: z.boolean().default(true),
  trackLots: z.boolean().default(false),
  trackSerials: z.boolean().default(false),
  allowNegativeStock: z.boolean().default(false),
});
