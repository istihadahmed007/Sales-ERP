import { BadRequestException } from '@nestjs/common';
import {
  aggregateSalesDocumentTotals,
  calculateSalesCommission,
  calculateSalesLineAmounts,
  computeProportionalCogsForReturn,
} from './sales-math';

describe('Sales Math Utilities', () => {
  it('computes line discounts and exclusive or inclusive taxes accurately', () => {
    const exclusive = calculateSalesLineAmounts({
      quantity: 3,
      unitPrice: 100,
      discountPercent: 10,
      taxRatePercent: 15,
      isTaxInclusive: false,
    });
    expect(exclusive).toEqual({
      grossAmount: 300,
      discountAmount: 30,
      netAmount: 270,
      taxAmount: 40.5,
      lineTotal: 310.5,
    });

    const inclusive = calculateSalesLineAmounts({
      quantity: 2,
      unitPrice: 115,
      discountPercent: 0,
      taxRatePercent: 15,
      isTaxInclusive: true,
    });
    expect(inclusive).toEqual({
      grossAmount: 230,
      discountAmount: 0,
      netAmount: 200,
      taxAmount: 30,
      lineTotal: 230,
    });
  });

  it('aggregates document totals and converts base currency precisely', () => {
    const l1 = calculateSalesLineAmounts({ quantity: 2, unitPrice: 180, taxRatePercent: 10 });
    const l2 = calculateSalesLineAmounts({ quantity: 1, unitPrice: 40, taxRatePercent: 0 });

    const totals = aggregateSalesDocumentTotals([l1, l2], 1.1);
    expect(totals).toEqual({
      subtotal: 400,
      discountAmount: 0,
      taxAmount: 36,
      totalAmount: 436,
      baseTotalAmount: 479.6,
    });
  });

  it('calculates salesperson commissions with optional minimum target threshold', () => {
    expect(
      calculateSalesCommission({
        baseSalesAmount: 1000,
        commissionRatePercent: 5,
        attainmentPercent: 60,
        minTargetAttainmentPercent: 80,
      }),
    ).toEqual({ eligible: false, commissionAmount: 0 });

    expect(
      calculateSalesCommission({
        baseSalesAmount: 1000,
        commissionRatePercent: 5,
        attainmentPercent: 85,
        minTargetAttainmentPercent: 80,
      }),
    ).toEqual({ eligible: true, commissionAmount: 50 });

    expect(() =>
      calculateSalesCommission({ baseSalesAmount: 100, commissionRatePercent: 0 }),
    ).toThrow(BadRequestException);
  });

  it('computes proportional COGS for restockable sales returns', () => {
    expect(computeProportionalCogsForReturn({ returnedQuantity: 3, unitCost: 42.3333 })).toBe(127);
    expect(computeProportionalCogsForReturn({ returnedQuantity: 0, unitCost: 50 })).toBe(0);
  });
});
