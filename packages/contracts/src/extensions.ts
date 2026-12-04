import { z } from 'zod';

// ==================== RETAIL EXTENSION ====================

export const CashierSessionStatusValues = ['OPEN', 'CLOSED'] as const;
export const RetailPromotionTypeValues = ['PERCENTAGE', 'FIXED_AMOUNT'] as const;
export const RetailPaymentMethodValues = [
  'CASH',
  'CARD',
  'MOBILE_WALLET',
  'BANK_TRANSFER',
] as const;
export const OnlineOrderStatusValues = [
  'PLACED',
  'RESERVED',
  'PICKING',
  'PACKED',
  'DISPATCHED',
  'DELIVERED',
  'CANCELLED',
] as const;
export const DeliveryAssignmentStatusValues = [
  'UNASSIGNED',
  'ASSIGNED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED',
] as const;
export const RetailReturnSourceTypeValues = ['POS_SALE', 'ONLINE_ORDER'] as const;
export const RetailReturnStatusValues = ['PROCESSED', 'REJECTED'] as const;
export const LoyaltyTransactionTypeValues = ['EARN', 'REDEEM', 'ADJUST'] as const;

export const RetailLineInputSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().optional(),
  quantity: z.number().positive(),
  unitPrice: z.number().nonnegative().optional(),
});

export const PosCheckoutSchema = z.object({
  sessionId: z.string().uuid(),
  customerId: z.string().uuid().optional(),
  promotionCode: z.string().trim().max(40).optional(),
  redeemLoyaltyPoints: z.number().int().min(0).optional(),
  paymentMethod: z.enum(RetailPaymentMethodValues).default('CASH'),
  tenderedAmount: z.number().nonnegative().optional(),
  notes: z.string().trim().max(500).optional(),
  lines: z.array(RetailLineInputSchema).min(1),
});

export const OnlineOrderCreateSchema = z.object({
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  customerId: z.string().uuid(),
  shippingAddress: z.string().trim().min(3).max(500),
  promotionCode: z.string().trim().max(40).optional(),
  redeemLoyaltyPoints: z.number().int().min(0).optional(),
  paymentMethod: z.enum(RetailPaymentMethodValues).optional(),
  payImmediately: z.boolean().optional(),
  notes: z.string().trim().max(500).optional(),
  lines: z.array(RetailLineInputSchema).min(1),
});

// ==================== TRAVEL EXTENSION ====================

export const TravelInquiryStatusValues = [
  'NEW',
  'QUALIFIED',
  'QUOTED',
  'BOOKED',
  'LOST',
] as const;
export const TravelPackageCategoryValues = [
  'LEISURE',
  'CORPORATE',
  'UMRAH_HAJJ',
  'HONEYMOON',
  'ADVENTURE',
  'VISA_ONLY',
] as const;
export const TravelQuotationStatusValues = [
  'DRAFT',
  'APPROVED',
  'REJECTED',
  'CONVERTED',
  'SUPERSEDED',
] as const;
export const TravelBookingStatusValues = [
  'DRAFT',
  'CONFIRMED',
  'TICKETED',
  'IN_TRAVEL',
  'COMPLETED',
  'CANCELLED',
] as const;
export const TravelSegmentStatusValues = [
  'RESERVED',
  'CONFIRMED',
  'TICKETED',
  'CHECKED_IN',
  'CANCELLED',
] as const;
export const TravelVisaStatusValues = [
  'DRAFT',
  'DOCUMENTS_COLLECTED',
  'SUBMITTED',
  'BIOMETRICS_DONE',
  'APPROVED',
  'REJECTED',
  'ISSUED',
] as const;
export const TravelDocumentTypeValues = [
  'PASSPORT',
  'VISA',
  'TICKET',
  'HOTEL_VOUCHER',
  'INSURANCE',
  'NID',
  'OTHER',
] as const;
export const TravelCostCategoryValues = [
  'FLIGHT',
  'HOTEL',
  'VISA',
  'TRANSPORT',
  'TOUR_GUIDE',
  'INSURANCE',
  'OTHER',
] as const;
export const TravelInstallmentStatusValues = [
  'SCHEDULED',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'CANCELLED',
] as const;
export const TravelCommissionStatusValues = [
  'ACCRUED',
  'PAID',
  'CANCELLED',
] as const;
export const TravelSupplierTypeValues = [
  'AIRLINE',
  'HOTEL',
  'DMC',
  'EMBASSY',
  'TRANSPORT',
  'INSURER',
] as const;
