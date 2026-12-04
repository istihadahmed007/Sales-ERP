import { BadRequestException } from '@nestjs/common';
import { AccountType, NormalBalance } from '@prisma/client';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundRate(value: number): number {
  return Math.round((value + Number.EPSILON) * 100_000_000) / 100_000_000;
}

export function convertToBaseCurrency(amount: number, exchangeRate: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    throw new BadRequestException('Invalid amount or positive exchange rate required');
  }
  return roundMoney(amount * exchangeRate);
}

export function calculateTaxSplit(
  enteredAmount: number,
  ratePercent: number,
  isInclusive: boolean,
): { netAmount: number; taxAmount: number; totalAmount: number } {
  if (!Number.isFinite(enteredAmount) || enteredAmount < 0) {
    throw new BadRequestException('Taxable amount cannot be negative');
  }
  if (!Number.isFinite(ratePercent) || ratePercent < 0) {
    throw new BadRequestException('Tax rate percentage cannot be negative');
  }

  if (ratePercent === 0) {
    const clean = roundMoney(enteredAmount);
    return { netAmount: clean, taxAmount: 0, totalAmount: clean };
  }

  if (isInclusive) {
    const totalAmount = roundMoney(enteredAmount);
    const netAmount = roundMoney(totalAmount / (1 + ratePercent / 100));
    const taxAmount = roundMoney(totalAmount - netAmount);
    return { netAmount, taxAmount, totalAmount };
  }

  const netAmount = roundMoney(enteredAmount);
  const taxAmount = roundMoney((netAmount * ratePercent) / 100);
  const totalAmount = roundMoney(netAmount + taxAmount);
  return { netAmount, taxAmount, totalAmount };
}

/**
 * Positive return value = Realized FX Gain (Credit FX Gain/Loss).
 * Negative return value = Realized FX Loss (Debit FX Gain/Loss).
 */
export function calculateRealizedFxGainLoss(params: {
  direction: 'INBOUND' | 'OUTBOUND';
  settledForeignAmount: number;
  documentRate: number;
  paymentRate: number;
}): number {
  const bankBase = roundMoney(params.settledForeignAmount * params.paymentRate);
  const bookBase = roundMoney(params.settledForeignAmount * params.documentRate);
  if (params.direction === 'INBOUND') {
    return roundMoney(bankBase - bookBase);
  }
  return roundMoney(bookBase - bankBase);
}

export interface RawJournalLineInput {
  accountId: string;
  partyId?: string | null;
  taxRateId?: string | null;
  description?: string | null;
  debitAmount: number;
  creditAmount: number;
  exchangeRate?: number;
}

export interface PreparedJournalLine {
  lineNumber: number;
  accountId: string;
  partyId: string | null;
  taxRateId: string | null;
  description: string | null;
  debitAmount: number;
  creditAmount: number;
  exchangeRate: number;
  baseDebitAmount: number;
  baseCreditAmount: number;
}

export interface ValidatedJournalTotals {
  lines: PreparedJournalLine[];
  totalDebit: number;
  totalCredit: number;
  baseTotalDebit: number;
  baseTotalCredit: number;
}

export function prepareAndValidateJournalLines(
  inputs: RawJournalLineInput[],
  defaultExchangeRate = 1,
): ValidatedJournalTotals {
  if (!Array.isArray(inputs) || inputs.length < 2) {
    throw new BadRequestException('A double-entry journal must contain at least 2 lines');
  }
  if (!Number.isFinite(defaultExchangeRate) || defaultExchangeRate <= 0) {
    throw new BadRequestException('Journal exchange rate must be positive');
  }

  const prepared: PreparedJournalLine[] = [];
  let totalDebit = 0;
  let totalCredit = 0;
  let baseTotalDebit = 0;
  let baseTotalCredit = 0;

  inputs.forEach((raw, idx) => {
    const debit = roundMoney(Number(raw.debitAmount ?? 0));
    const credit = roundMoney(Number(raw.creditAmount ?? 0));
    const lineRate = roundRate(Number(raw.exchangeRate ?? defaultExchangeRate));

    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      throw new BadRequestException(`Journal line ${idx + 1} contains negative or invalid amounts`);
    }
    if (debit > 0 && credit > 0) {
      throw new BadRequestException(
        `Journal line ${idx + 1} cannot have both non-zero debit and credit`,
      );
    }
    if (debit === 0 && credit === 0) {
      throw new BadRequestException(`Journal line ${idx + 1} must have a positive debit or credit`);
    }

    const baseDebit = debit > 0 ? convertToBaseCurrency(debit, lineRate) : 0;
    const baseCredit = credit > 0 ? convertToBaseCurrency(credit, lineRate) : 0;

    totalDebit = roundMoney(totalDebit + debit);
    totalCredit = roundMoney(totalCredit + credit);
    baseTotalDebit = roundMoney(baseTotalDebit + baseDebit);
    baseTotalCredit = roundMoney(baseTotalCredit + baseCredit);

    prepared.push({
      lineNumber: idx + 1,
      accountId: raw.accountId,
      partyId: raw.partyId ?? null,
      taxRateId: raw.taxRateId ?? null,
      description: raw.description?.trim() ?? null,
      debitAmount: debit,
      creditAmount: credit,
      exchangeRate: lineRate,
      baseDebitAmount: baseDebit,
      baseCreditAmount: baseCredit,
    });
  });

  if (totalDebit <= 0) {
    throw new BadRequestException('Journal total amount must be greater than zero');
  }
  if (totalDebit !== totalCredit) {
    throw new BadRequestException(
      `Journal entry is unbalanced: debits (${totalDebit.toFixed(2)}) != credits (${totalCredit.toFixed(2)})`,
    );
  }
  if (baseTotalDebit !== baseTotalCredit) {
    throw new BadRequestException(
      `Base currency journal entry is unbalanced: base debits (${baseTotalDebit.toFixed(2)}) != base credits (${baseTotalCredit.toFixed(2)})`,
    );
  }

  return {
    lines: prepared,
    totalDebit,
    totalCredit,
    baseTotalDebit,
    baseTotalCredit,
  };
}

export function computeNaturalAccountBalance(
  accountType: AccountType,
  normalBalance: NormalBalance,
  baseDebit: number,
  baseCredit: number,
): number {
  const isDebitNormal =
    normalBalance === NormalBalance.DEBIT ||
    accountType === AccountType.ASSET ||
    accountType === AccountType.EXPENSE;
  return roundMoney(isDebitNormal ? baseDebit - baseCredit : baseCredit - baseDebit);
}

export function computeAgingBucket(
  dueDate: Date,
  asOfDate: Date,
): 'CURRENT' | 'DAYS_1_30' | 'DAYS_31_60' | 'DAYS_61_90' | 'DAYS_90_PLUS' {
  const diffMs = asOfDate.getTime() - dueDate.getTime();
  const daysPastDue = Math.floor(diffMs / 86_400_000);
  if (daysPastDue <= 0) return 'CURRENT';
  if (daysPastDue <= 30) return 'DAYS_1_30';
  if (daysPastDue <= 60) return 'DAYS_31_60';
  if (daysPastDue <= 90) return 'DAYS_61_90';
  return 'DAYS_90_PLUS';
}
