import { BadRequestException } from '@nestjs/common';
import { AccountType, NormalBalance } from '@prisma/client';
import {
  calculateRealizedFxGainLoss,
  calculateTaxSplit,
  computeAgingBucket,
  computeNaturalAccountBalance,
  convertToBaseCurrency,
  prepareAndValidateJournalLines,
  roundMoney,
} from './accounting-math';

describe('Accounting Math & Double-Entry Validators', () => {
  it('rounds currency cleanly without floating-point drift', () => {
    expect(roundMoney(10.005)).toBe(10.01);
    expect(roundMoney(19.99 * 3)).toBe(59.97);
    expect(convertToBaseCurrency(100, 1.1234)).toBe(112.34);
    expect(() => convertToBaseCurrency(100, 0)).toThrow(BadRequestException);
  });

  it('computes exclusive and inclusive tax splits accurately', () => {
    expect(calculateTaxSplit(1000, 15, false)).toEqual({
      netAmount: 1000,
      taxAmount: 150,
      totalAmount: 1150,
    });
    expect(calculateTaxSplit(1150, 15, true)).toEqual({
      netAmount: 1000,
      taxAmount: 150,
      totalAmount: 1150,
    });
    expect(calculateTaxSplit(250, 0, false)).toEqual({
      netAmount: 250,
      taxAmount: 0,
      totalAmount: 250,
    });
  });

  it('calculates realized FX gain and loss accurately for both AR and AP settlements', () => {
    // AR: EUR 100 booked at 1.10 ($110), collected at 1.15 ($115) -> +$5 Gain
    expect(
      calculateRealizedFxGainLoss({
        direction: 'INBOUND',
        settledForeignAmount: 100,
        documentRate: 1.1,
        paymentRate: 1.15,
      }),
    ).toBe(5);

    // AR: EUR 100 booked at 1.10 ($110), collected at 1.05 ($105) -> -$5 Loss
    expect(
      calculateRealizedFxGainLoss({
        direction: 'INBOUND',
        settledForeignAmount: 100,
        documentRate: 1.1,
        paymentRate: 1.05,
      }),
    ).toBe(-5);

    // AP: EUR 100 booked at 1.10 ($110), paid at 1.04 ($104) -> +$6 Gain
    expect(
      calculateRealizedFxGainLoss({
        direction: 'OUTBOUND',
        settledForeignAmount: 100,
        documentRate: 1.1,
        paymentRate: 1.04,
      }),
    ).toBe(6);

    // AP: EUR 100 booked at 1.10 ($110), paid at 1.16 ($116) -> -$6 Loss
    expect(
      calculateRealizedFxGainLoss({
        direction: 'OUTBOUND',
        settledForeignAmount: 100,
        documentRate: 1.1,
        paymentRate: 1.16,
      }),
    ).toBe(-6);
  });

  it('validates balanced double-entry journal lines and rejects malformed or unbalanced lines', () => {
    const valid = prepareAndValidateJournalLines(
      [
        { accountId: 'acc-1', debitAmount: 100, creditAmount: 0 },
        { accountId: 'acc-2', debitAmount: 0, creditAmount: 85 },
        { accountId: 'acc-3', debitAmount: 0, creditAmount: 15 },
      ],
      1.2,
    );
    expect(valid.totalDebit).toBe(100);
    expect(valid.totalCredit).toBe(100);
    expect(valid.baseTotalDebit).toBe(120);
    expect(valid.baseTotalCredit).toBe(120);

    // Fewer than 2 lines
    expect(() =>
      prepareAndValidateJournalLines([{ accountId: 'a', debitAmount: 10, creditAmount: 0 }]),
    ).toThrow(BadRequestException);

    // Unbalanced debits != credits
    expect(() =>
      prepareAndValidateJournalLines([
        { accountId: 'a', debitAmount: 100, creditAmount: 0 },
        { accountId: 'b', debitAmount: 0, creditAmount: 99.99 },
      ]),
    ).toThrow(BadRequestException);

    // Both debit and credit on same line
    expect(() =>
      prepareAndValidateJournalLines([
        { accountId: 'a', debitAmount: 50, creditAmount: 50 },
        { accountId: 'b', debitAmount: 0, creditAmount: 0 },
      ]),
    ).toThrow(BadRequestException);

    // Negative amounts
    expect(() =>
      prepareAndValidateJournalLines([
        { accountId: 'a', debitAmount: -10, creditAmount: 0 },
        { accountId: 'b', debitAmount: 0, creditAmount: -10 },
      ]),
    ).toThrow(BadRequestException);
  });

  it('computes signed account balances and AR/AP aging buckets correctly', () => {
    expect(computeNaturalAccountBalance(AccountType.ASSET, NormalBalance.DEBIT, 500, 120)).toBe(380);
    expect(computeNaturalAccountBalance(AccountType.REVENUE, NormalBalance.CREDIT, 50, 450)).toBe(400);
    expect(computeNaturalAccountBalance(AccountType.EXPENSE, NormalBalance.DEBIT, 220, 20)).toBe(200);

    const asOf = new Date('2026-11-30T00:00:00Z');
    expect(computeAgingBucket(new Date('2026-12-05T00:00:00Z'), asOf)).toBe('CURRENT');
    expect(computeAgingBucket(new Date('2026-11-15T00:00:00Z'), asOf)).toBe('DAYS_1_30');
    expect(computeAgingBucket(new Date('2026-10-15T00:00:00Z'), asOf)).toBe('DAYS_31_60');
    expect(computeAgingBucket(new Date('2026-09-10T00:00:00Z'), asOf)).toBe('DAYS_61_90');
    expect(computeAgingBucket(new Date('2026-08-01T00:00:00Z'), asOf)).toBe('DAYS_90_PLUS');
  });
});
