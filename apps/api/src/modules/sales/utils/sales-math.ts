import { BadRequestException } from '@nestjs/common';
import { calculateTaxSplit, convertToBaseCurrency, roundMoney } from '../../accounting/utils/accounting-math';

export interface ComputedSalesLine {
  grossAmount: number;
  discountAmount: number;
  netAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export function calculateSalesLineAmounts(params: {
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  taxRatePercent?: number;
  isTaxInclusive?: boolean;
}): ComputedSalesLine {
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    throw new BadRequestException('Sales line quantity must be greater than zero');
  }
  if (!Number.isFinite(params.unitPrice) || params.unitPrice < 0) {
    throw new BadRequestException('Sales line unit price cannot be negative');
  }
  const discountPct = params.discountPercent ?? 0;
  if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 100) {
    throw new BadRequestException('Discount percent must be between 0 and 100');
  }

  const grossAmount = roundMoney(params.quantity * params.unitPrice);
  const discountAmount = roundMoney((grossAmount * discountPct) / 100);
  const discountedTotal = roundMoney(grossAmount - discountAmount);

  const taxSplit = calculateTaxSplit(
    discountedTotal,
    params.taxRatePercent ?? 0,
    params.isTaxInclusive ?? false,
  );

  return {
    grossAmount,
    discountAmount,
    netAmount: taxSplit.netAmount,
    taxAmount: taxSplit.taxAmount,
    lineTotal: taxSplit.totalAmount,
  };
}

export function aggregateSalesDocumentTotals(
  lines: ReadonlyArray<{ discountAmount: number; netAmount: number; taxAmount: number; lineTotal: number }>,
  exchangeRate = 1,
): {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  baseTotalAmount: number;
} {
  let subtotal = 0;
  let discountAmount = 0;
  let taxAmount = 0;
  let totalAmount = 0;

  for (const line of lines) {
    subtotal = roundMoney(subtotal + line.netAmount);
    discountAmount = roundMoney(discountAmount + line.discountAmount);
    taxAmount = roundMoney(taxAmount + line.taxAmount);
    totalAmount = roundMoney(totalAmount + line.lineTotal);
  }

  const baseTotalAmount = convertToBaseCurrency(totalAmount, exchangeRate);
  return {
    subtotal,
    discountAmount,
    taxAmount,
    totalAmount,
    baseTotalAmount,
  };
}

export function calculateSalesCommission(params: {
  baseSalesAmount: number;
  commissionRatePercent: number;
  attainmentPercent?: number | null;
  minTargetAttainmentPercent?: number | null;
}): { eligible: boolean; commissionAmount: number } {
  if (!Number.isFinite(params.baseSalesAmount) || params.baseSalesAmount < 0) {
    throw new BadRequestException('Commission base sales amount cannot be negative');
  }
  if (!Number.isFinite(params.commissionRatePercent) || params.commissionRatePercent <= 0 || params.commissionRatePercent > 100) {
    throw new BadRequestException('Commission rate percent must be > 0 and <= 100');
  }

  if (
    params.minTargetAttainmentPercent !== undefined &&
    params.minTargetAttainmentPercent !== null &&
    (params.attainmentPercent ?? 0) < params.minTargetAttainmentPercent
  ) {
    return { eligible: false, commissionAmount: 0 };
  }

  return {
    eligible: true,
    commissionAmount: roundMoney((params.baseSalesAmount * params.commissionRatePercent) / 100),
  };
}

export function computeProportionalCogsForReturn(params: {
  returnedQuantity: number;
  unitCost: number;
}): number {
  if (params.returnedQuantity <= 0 || params.unitCost <= 0) {
    return 0;
  }
  return roundMoney(params.returnedQuantity * params.unitCost);
}
