import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountSubType,
  AccountType,
  CashFlowCategory,
  FiscalPeriodStatus,
  JournalEntryStatus,
  JournalSourceType,
  NormalBalance,
  PostingEventType,
  Prisma,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES } from '@salesflow/shared';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import {
  prepareAndValidateJournalLines,
  RawJournalLineInput,
  roundRate,
} from '../utils/accounting-math';

export interface StandardAccountSeed {
  code: string;
  name: string;
  accountType: AccountType;
  accountSubType: AccountSubType;
  normalBalance: NormalBalance;
  cashFlowCategory: CashFlowCategory;
}

export const DEFAULT_CHART_OF_ACCOUNTS: StandardAccountSeed[] = [
  { code: '1000', name: 'Cash on Hand', accountType: AccountType.ASSET, accountSubType: AccountSubType.CASH, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.CASH_EQUIVALENT },
  { code: '1010', name: 'Operating Bank Account', accountType: AccountType.ASSET, accountSubType: AccountSubType.BANK, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.CASH_EQUIVALENT },
  { code: '1100', name: 'Accounts Receivable', accountType: AccountType.ASSET, accountSubType: AccountSubType.ACCOUNTS_RECEIVABLE, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '1200', name: 'Inventory Asset', accountType: AccountType.ASSET, accountSubType: AccountSubType.INVENTORY_ASSET, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '1250', name: 'Input Tax Recoverable', accountType: AccountType.ASSET, accountSubType: AccountSubType.INPUT_TAX_ASSET, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '1500', name: 'Property & Equipment', accountType: AccountType.ASSET, accountSubType: AccountSubType.FIXED_ASSET, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.INVESTING },
  { code: '2000', name: 'Accounts Payable', accountType: AccountType.LIABILITY, accountSubType: AccountSubType.ACCOUNTS_PAYABLE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '2100', name: 'Output Tax Payable', accountType: AccountType.LIABILITY, accountSubType: AccountSubType.TAX_PAYABLE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '2150', name: 'Goods Received Not Invoiced (GRNI)', accountType: AccountType.LIABILITY, accountSubType: AccountSubType.GRNI_CLEARING, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '2200', name: 'Sales Commissions Payable', accountType: AccountType.LIABILITY, accountSubType: AccountSubType.COMMISSIONS_PAYABLE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '3000', name: 'Owner Capital', accountType: AccountType.EQUITY, accountSubType: AccountSubType.OWNER_EQUITY, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.FINANCING },
  { code: '3100', name: 'Retained Earnings', accountType: AccountType.EQUITY, accountSubType: AccountSubType.RETAINED_EARNINGS, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.NONE },
  { code: '4000', name: 'Sales Revenue', accountType: AccountType.REVENUE, accountSubType: AccountSubType.OPERATING_REVENUE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '4100', name: 'Sales Returns & Allowances', accountType: AccountType.REVENUE, accountSubType: AccountSubType.SALES_RETURNS, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '5000', name: 'Cost of Goods Sold', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.COGS, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '6000', name: 'Operating Expenses', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.OPERATING_EXPENSE, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '6100', name: 'Sales Commission Expense', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.COMMISSION_EXPENSE, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '6200', name: 'Inventory Adjustments & Shrinkage', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.INVENTORY_ADJUSTMENT, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '6300', name: 'Bank Fees & Charges', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.OTHER_EXPENSE, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
  { code: '6400', name: 'Realized FX Gain/Loss', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.FX_GAIN_LOSS, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
];

export interface CreateJournalInternalInput {
  tenantId: string;
  companyId: string;
  branchId?: string | null;
  entryDate: Date;
  sourceType: JournalSourceType;
  sourceId?: string | null;
  referenceNumber?: string | null;
  description: string;
  currency?: string;
  exchangeRate?: number;
  requiresApproval?: boolean;
  postImmediately?: boolean;
  allowClosingPeriod?: boolean;
  isReversal?: boolean;
  reversalOfEntryId?: string | null;
  idempotencyKey?: string;
  createdByUserId: string;
  correlationId?: string;
  lines: RawJournalLineInput[];
}

export interface CommittedDomainEventRef {
  id: string;
  tenantId: string;
  companyId: string;
  eventName: string;
  aggregateType: string;
  aggregateId: string;
}

@Injectable()
export class AccountingLedgerService {
  constructor(private readonly domainEventsService: DomainEventsService) {}

  async recordFinancialAuditInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      branchId?: string | null;
      actorUserId: string;
      action: string;
      entityType: string;
      entityId: string;
      beforeState?: Record<string, unknown> | null;
      afterState?: Record<string, unknown> | null;
      correlationId?: string;
    },
  ) {
    return tx.financialAuditLog.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        branchId: params.branchId ?? null,
        actorUserId: params.actorUserId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        ...(params.beforeState ? { beforeState: params.beforeState as Prisma.InputJsonValue } : {}),
        ...(params.afterState ? { afterState: params.afterState as Prisma.InputJsonValue } : {}),
        correlationId: params.correlationId ?? null,
      },
    });
  }

  async resolveExchangeRate(
    tx: Prisma.TransactionClient,
    companyId: string,
    currency: string,
    baseCurrency: string,
    asOfDate: Date,
    overrideRate?: number,
  ): Promise<number> {
    const src = currency.toUpperCase();
    const base = baseCurrency.toUpperCase();
    if (src === base) {
      return 1;
    }
    if (overrideRate && overrideRate > 0) {
      return roundRate(overrideRate);
    }

    const rateRow = await tx.currencyExchangeRate.findFirst({
      where: {
        companyId,
        fromCurrency: src,
        toCurrency: base,
        effectiveDate: { lte: asOfDate },
      },
      orderBy: { effectiveDate: 'desc' },
    });
    if (!rateRow) {
      throw new BadRequestException(
        `No exchange rate configured from ${src} to ${base} on or before ${asOfDate.toISOString().slice(0, 10)}`,
      );
    }
    return roundRate(Number(rateRow.rate));
  }

  async assertFiscalPeriodForDate(
    tx: Prisma.TransactionClient,
    companyId: string,
    entryDate: Date,
    allowClosing = false,
  ) {
    const period = await tx.fiscalPeriod.findFirst({
      where: {
        companyId,
        startDate: { lte: entryDate },
        endDate: { gte: entryDate },
      },
    });
    if (!period) {
      throw new BadRequestException(
        `No fiscal period covers posting date ${entryDate.toISOString().slice(0, 10)}`,
      );
    }
    if (
      period.status === FiscalPeriodStatus.CLOSED ||
      period.status === FiscalPeriodStatus.LOCKED ||
      (period.status === FiscalPeriodStatus.CLOSING && !allowClosing)
    ) {
      throw new ForbiddenException(
        `Fiscal period '${period.code}' is ${period.status}; posting is forbidden`,
      );
    }
    return period;
  }

  async createAndPostJournalInTx(
    tx: Prisma.TransactionClient,
    input: CreateJournalInternalInput,
  ): Promise<{
    entry: Prisma.JournalEntryGetPayload<{ include: { lines: true; fiscalPeriod: true } }>;
    committedEvents: CommittedDomainEventRef[];
  }> {
    const idemKey = input.idempotencyKey?.trim() || `JE-${crypto.randomUUID()}`;
    const existing = await tx.journalEntry.findUnique({
      where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: idemKey } },
    });
    if (existing) {
      throw new ConflictException(`Duplicate journal prevented for idempotencyKey '${idemKey}'`);
    }

    const company = await tx.company.findFirst({
      where: { id: input.companyId, tenantId: input.tenantId, deletedAt: null },
      select: { id: true, baseCurrency: true },
    });
    if (!company) {
      throw new NotFoundException('Company not found in tenant');
    }

    const fiscalPeriod = await this.assertFiscalPeriodForDate(
      tx,
      input.companyId,
      input.entryDate,
      Boolean(input.allowClosingPeriod),
    );

    const txCurrency = (input.currency || company.baseCurrency).toUpperCase();
    const fxRate = await this.resolveExchangeRate(
      tx,
      input.companyId,
      txCurrency,
      company.baseCurrency,
      input.entryDate,
      input.exchangeRate,
    );

    // Validate all referenced accounts belong to company, are active, and allow direct posting
    const uniqueAccountIds = Array.from(new Set(input.lines.map((l) => l.accountId)));
    const accounts = await tx.account.findMany({
      where: { companyId: input.companyId, tenantId: input.tenantId, id: { in: uniqueAccountIds } },
    });
    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    for (const accId of uniqueAccountIds) {
      const acc = accountMap.get(accId);
      if (!acc) {
        throw new NotFoundException(`GL account '${accId}' was not found in this company`);
      }
      if (!acc.isActive) {
        throw new BadRequestException(`GL account '${acc.code} ${acc.name}' is inactive`);
      }
      if (!acc.allowPosting) {
        throw new BadRequestException(
          `GL account '${acc.code} ${acc.name}' is a header/summary account and does not allow direct posting`,
        );
      }
    }

    const validated = prepareAndValidateJournalLines(input.lines, fxRate);
    const shouldPostNow = Boolean(input.postImmediately) && !input.requiresApproval;
    const status = shouldPostNow
      ? JournalEntryStatus.POSTED
      : input.requiresApproval
        ? JournalEntryStatus.PENDING_APPROVAL
        : JournalEntryStatus.DRAFT;

    const now = new Date();
    const entry = await tx.journalEntry.create({
      data: {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: input.branchId ?? null,
        fiscalPeriodId: fiscalPeriod.id,
        entryNumber: generateRecordCode('JE'),
        entryDate: input.entryDate,
        postingDate: shouldPostNow ? input.entryDate : null,
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        referenceNumber: input.referenceNumber ?? null,
        description: input.description.trim(),
        currency: txCurrency,
        exchangeRate: fxRate,
        totalDebit: validated.totalDebit,
        totalCredit: validated.totalCredit,
        baseTotalDebit: validated.baseTotalDebit,
        baseTotalCredit: validated.baseTotalCredit,
        requiresApproval: Boolean(input.requiresApproval),
        status,
        isReversal: Boolean(input.isReversal),
        reversalOfEntryId: input.reversalOfEntryId ?? null,
        idempotencyKey: idemKey,
        createdByUserId: input.createdByUserId,
        postedByUserId: shouldPostNow ? input.createdByUserId : null,
        postedAt: shouldPostNow ? now : null,
      },
    });

    const createdLines: Array<Prisma.JournalLineGetPayload<Record<string, never>>> = [];
    for (const line of validated.lines) {
      const jl = await tx.journalLine.create({
        data: {
          companyId: input.companyId,
          branchId: input.branchId ?? null,
          journalEntryId: entry.id,
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          partyId: line.partyId,
          taxRateId: line.taxRateId,
          description: line.description ?? entry.description,
          currency: txCurrency,
          exchangeRate: line.exchangeRate,
          debitAmount: line.debitAmount,
          creditAmount: line.creditAmount,
          baseDebitAmount: line.baseDebitAmount,
          baseCreditAmount: line.baseCreditAmount,
        },
      });
      createdLines.push(jl);
    }

    const committedEvents: CommittedDomainEventRef[] = [];

    if (shouldPostNow) {
      await this.writeGeneralLedgerForEntry(tx, entry, createdLines);
      await this.recordFinancialAuditInTx(tx, {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: input.branchId,
        actorUserId: input.createdByUserId,
        action: 'JOURNAL_POSTED',
        entityType: 'journal_entry',
        entityId: entry.id,
        afterState: {
          entryNumber: entry.entryNumber,
          sourceType: entry.sourceType,
          baseTotalDebit: validated.baseTotalDebit,
          fiscalPeriodCode: fiscalPeriod.code,
        },
        correlationId: input.correlationId,
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: input.branchId,
        aggregateType: 'JOURNAL_ENTRY',
        aggregateId: entry.id,
        eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_JOURNAL_POSTED,
        correlationId: input.correlationId,
        idempotencyKey: `EVT:JE_POST:${entry.id}`,
        payload: {
          journalEntryId: entry.id,
          entryNumber: entry.entryNumber,
          sourceType: entry.sourceType,
          currency: txCurrency,
          baseTotalDebit: validated.baseTotalDebit,
          fiscalPeriodId: fiscalPeriod.id,
        },
      });
      committedEvents.push(evt);
    } else {
      await this.recordFinancialAuditInTx(tx, {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: input.branchId,
        actorUserId: input.createdByUserId,
        action: input.requiresApproval ? 'JOURNAL_SUBMITTED_FOR_APPROVAL' : 'JOURNAL_DRAFT_CREATED',
        entityType: 'journal_entry',
        entityId: entry.id,
        afterState: {
          entryNumber: entry.entryNumber,
          status,
          baseTotalDebit: validated.baseTotalDebit,
        },
        correlationId: input.correlationId,
      });
    }

    const hydrated = await tx.journalEntry.findUnique({
      where: { id: entry.id },
      include: { lines: true, fiscalPeriod: true },
    });
    return { entry: hydrated!, committedEvents };
  }

  async postJournalEntryInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      journalEntryId: string;
      actorUserId: string;
      correlationId?: string;
    },
  ): Promise<{ entry: Prisma.JournalEntryGetPayload<{ include: { lines: true } }>; committedEvents: CommittedDomainEventRef[] }> {
    const entry = await tx.journalEntry.findFirst({
      where: { id: params.journalEntryId, tenantId: params.tenantId },
      include: { lines: true },
    });
    if (!entry) {
      throw new NotFoundException('Journal entry was not found');
    }
    if (entry.status === JournalEntryStatus.POSTED || entry.status === JournalEntryStatus.REVERSED) {
      throw new BadRequestException(`Journal entry '${entry.entryNumber}' is already ${entry.status}`);
    }
    if (entry.requiresApproval && entry.status !== JournalEntryStatus.APPROVED) {
      throw new ForbiddenException(
        `Journal entry '${entry.entryNumber}' requires formal approval before posting`,
      );
    }

    await this.assertFiscalPeriodForDate(tx, entry.companyId, entry.entryDate, false);

    prepareAndValidateJournalLines(
      entry.lines.map((l) => ({
        accountId: l.accountId,
        debitAmount: Number(l.debitAmount),
        creditAmount: Number(l.creditAmount),
        exchangeRate: Number(l.exchangeRate),
      })),
      Number(entry.exchangeRate),
    );

    const posted = await tx.journalEntry.update({
      where: { id: entry.id },
      data: {
        status: JournalEntryStatus.POSTED,
        postingDate: entry.entryDate,
        postedByUserId: params.actorUserId,
        postedAt: new Date(),
      },
      include: { lines: true },
    });

    await this.writeGeneralLedgerForEntry(tx, posted, posted.lines);
    await this.recordFinancialAuditInTx(tx, {
      tenantId: entry.tenantId,
      companyId: entry.companyId,
      branchId: entry.branchId,
      actorUserId: params.actorUserId,
      action: 'JOURNAL_POSTED',
      entityType: 'journal_entry',
      entityId: entry.id,
      afterState: { entryNumber: entry.entryNumber, baseTotalDebit: Number(entry.baseTotalDebit) },
      correlationId: params.correlationId,
    });

    const evt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId: entry.tenantId,
      companyId: entry.companyId,
      branchId: entry.branchId,
      aggregateType: 'JOURNAL_ENTRY',
      aggregateId: entry.id,
      eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_JOURNAL_POSTED,
      correlationId: params.correlationId,
      idempotencyKey: `EVT:JE_POST:${entry.id}`,
      payload: {
        journalEntryId: entry.id,
        entryNumber: entry.entryNumber,
        sourceType: entry.sourceType,
        baseTotalDebit: Number(entry.baseTotalDebit),
      },
    });

    return { entry: posted, committedEvents: [evt] };
  }

  async reverseJournalEntryInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      journalEntryId: string;
      actorUserId: string;
      reversalDate?: Date;
      reason?: string;
      correlationId?: string;
    },
  ) {
    const original = await tx.journalEntry.findFirst({
      where: { id: params.journalEntryId, tenantId: params.tenantId },
      include: { lines: true },
    });
    if (!original) {
      throw new NotFoundException('Journal entry was not found');
    }
    if (original.status !== JournalEntryStatus.POSTED) {
      throw new BadRequestException(
        `Only POSTED journal entries can be reversed (current status: ${original.status})`,
      );
    }
    if (original.reversedEntryId) {
      throw new ConflictException(`Journal entry '${original.entryNumber}' has already been reversed`);
    }

    const revDate = params.reversalDate ?? new Date();
    const { entry: reversalEntry, committedEvents } = await this.createAndPostJournalInTx(tx, {
      tenantId: original.tenantId,
      companyId: original.companyId,
      branchId: original.branchId,
      entryDate: revDate,
      sourceType: JournalSourceType.REVERSAL,
      sourceId: original.id,
      referenceNumber: original.entryNumber,
      description: `Reversal of ${original.entryNumber}${params.reason ? `: ${params.reason}` : ''}`,
      currency: original.currency,
      exchangeRate: Number(original.exchangeRate),
      requiresApproval: false,
      postImmediately: true,
      isReversal: true,
      reversalOfEntryId: original.id,
      idempotencyKey: `REV:${original.id}`,
      createdByUserId: params.actorUserId,
      correlationId: params.correlationId,
      lines: original.lines.map((l) => ({
        accountId: l.accountId,
        partyId: l.partyId,
        taxRateId: l.taxRateId,
        description: `Reversal: ${l.description ?? original.description}`,
        debitAmount: Number(l.creditAmount),
        creditAmount: Number(l.debitAmount),
        exchangeRate: Number(l.exchangeRate),
      })),
    });

    await tx.journalEntry.update({
      where: { id: original.id },
      data: {
        status: JournalEntryStatus.REVERSED,
        reversedEntryId: reversalEntry.id,
      },
    });

    await this.recordFinancialAuditInTx(tx, {
      tenantId: original.tenantId,
      companyId: original.companyId,
      branchId: original.branchId,
      actorUserId: params.actorUserId,
      action: 'JOURNAL_REVERSED',
      entityType: 'journal_entry',
      entityId: original.id,
      beforeState: { status: JournalEntryStatus.POSTED },
      afterState: { status: JournalEntryStatus.REVERSED, reversalEntryId: reversalEntry.id },
      correlationId: params.correlationId,
    });

    const revEvt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId: original.tenantId,
      companyId: original.companyId,
      branchId: original.branchId,
      aggregateType: 'JOURNAL_ENTRY',
      aggregateId: reversalEntry.id,
      eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_JOURNAL_REVERSED,
      correlationId: params.correlationId,
      idempotencyKey: `EVT:JE_REV:${original.id}`,
      payload: {
        originalJournalId: original.id,
        originalEntryNumber: original.entryNumber,
        reversalJournalId: reversalEntry.id,
        reversalEntryNumber: reversalEntry.entryNumber,
      },
    });
    committedEvents.push(revEvt);

    return { originalId: original.id, reversalEntry, committedEvents };
  }

  private async writeGeneralLedgerForEntry(
    tx: Prisma.TransactionClient,
    entry: {
      id: string;
      tenantId: string;
      companyId: string;
      branchId: string | null;
      fiscalPeriodId: string;
      entryNumber: string;
      entryDate: Date;
      postingDate: Date | null;
      sourceType: JournalSourceType;
      sourceId: string | null;
      currency: string;
    },
    lines: Array<{
      id: string;
      accountId: string;
      partyId: string | null;
      description: string | null;
      currency: string;
      exchangeRate: unknown;
      debitAmount: unknown;
      creditAmount: unknown;
      baseDebitAmount: unknown;
      baseCreditAmount: unknown;
    }>,
  ) {
    const postingDate = entry.postingDate ?? entry.entryDate;
    for (const line of lines) {
      const baseDebit = Number(line.baseDebitAmount);
      const baseCredit = Number(line.baseCreditAmount);
      await tx.generalLedgerEntry.create({
        data: {
          tenantId: entry.tenantId,
          companyId: entry.companyId,
          branchId: entry.branchId,
          fiscalPeriodId: entry.fiscalPeriodId,
          journalEntryId: entry.id,
          journalLineId: line.id,
          accountId: line.accountId,
          partyId: line.partyId,
          entryNumber: entry.entryNumber,
          postingDate,
          sourceType: entry.sourceType,
          sourceId: entry.sourceId,
          currency: line.currency,
          exchangeRate: Number(line.exchangeRate),
          debitAmount: Number(line.debitAmount),
          creditAmount: Number(line.creditAmount),
          baseDebitAmount: baseDebit,
          baseCreditAmount: baseCredit,
          signedBaseAmount: baseDebit - baseCredit,
          description: line.description,
        },
      });
    }
  }

  async bootstrapCompanyCoaAndRulesInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      userId: string;
      fiscalYear?: number;
      correlationId?: string;
    },
  ) {
    const company = await tx.company.findFirst({
      where: { id: params.companyId, tenantId: params.tenantId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException('Company was not found in tenant');
    }

    const accountByCode = new Map<string, string>();
    for (const seed of DEFAULT_CHART_OF_ACCOUNTS) {
      const existing = await tx.account.findUnique({
        where: { companyId_code: { companyId: params.companyId, code: seed.code } },
      });
      if (existing) {
        accountByCode.set(seed.code, existing.id);
      } else {
        const created = await tx.account.create({
          data: {
            tenantId: params.tenantId,
            companyId: params.companyId,
            code: seed.code,
            name: seed.name,
            accountType: seed.accountType,
            accountSubType: seed.accountSubType,
            normalBalance: seed.normalBalance,
            cashFlowCategory: seed.cashFlowCategory,
            currency: company.baseCurrency,
            allowPosting: true,
            isSystem: true,
            isActive: true,
          },
        });
        accountByCode.set(seed.code, created.id);
      }
    }

    // Seed Fiscal Year + 12 monthly Fiscal Periods if none exist for target year
    const year = params.fiscalYear ?? new Date().getUTCFullYear();
    const fyCode = `FY${year}`;
    let fy = await tx.fiscalYear.findUnique({
      where: { companyId_code: { companyId: params.companyId, code: fyCode } },
    });
    if (!fy) {
      fy = await tx.fiscalYear.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId,
          code: fyCode,
          name: `Fiscal Year ${year}`,
          startDate: new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0)),
          endDate: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)),
          status: FiscalPeriodStatus.OPEN,
        },
      });
      for (let m = 0; m < 12; m++) {
        const pNum = m + 1;
        const pCode = `${year}-${String(pNum).padStart(2, '0')}`;
        const startDate = new Date(Date.UTC(year, m, 1, 0, 0, 0, 0));
        const endDate = new Date(Date.UTC(year, m + 1, 0, 23, 59, 59, 999));
        await tx.fiscalPeriod.create({
          data: {
            tenantId: params.tenantId,
            companyId: params.companyId,
            fiscalYearId: fy.id,
            periodNumber: pNum,
            code: pCode,
            name: `${year} Period ${String(pNum).padStart(2, '0')}`,
            startDate,
            endDate,
            status: FiscalPeriodStatus.OPEN,
          },
        });
      }
    }

    // Default Operating Bank Account
    const existingBank = await tx.bankAccount.findUnique({
      where: { companyId_code: { companyId: params.companyId, code: 'BANK-MAIN' } },
    });
    if (!existingBank) {
      await tx.bankAccount.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId,
          glAccountId: accountByCode.get('1010')!,
          code: 'BANK-MAIN',
          name: `${company.displayName} Operating Bank`,
          bankName: 'Primary Settlement Bank',
          accountNumberLast4: '0001',
          currency: company.baseCurrency,
          isDefault: true,
          isActive: true,
        },
      });
    }

    // Seed Standard Posting Rules covering all 8 required business areas
    const defaultRules: Array<{
      code: string;
      name: string;
      eventType: PostingEventType;
      dr: string;
      cr: string;
      tax?: string;
      secDr?: string;
      secCr?: string;
    }> = [
      { code: 'RULE_SALE_INV', name: 'Sales Invoice Posting', eventType: PostingEventType.SALE_INVOICE, dr: '1100', cr: '4000', tax: '2100', secDr: '5000', secCr: '1200' },
      { code: 'RULE_PURCH_BILL', name: 'Purchase Bill Posting', eventType: PostingEventType.PURCHASE_BILL, dr: '2150', cr: '2000', tax: '1250' },
      { code: 'RULE_PAY_REC', name: 'Customer Payment Receipt', eventType: PostingEventType.PAYMENT_RECEIPT, dr: '1010', cr: '1100' },
      { code: 'RULE_PAY_DISB', name: 'Supplier Payment Disbursement', eventType: PostingEventType.PAYMENT_DISBURSEMENT, dr: '2000', cr: '1010' },
      { code: 'RULE_EXP_CLAIM', name: 'Expense Claim Posting', eventType: PostingEventType.EXPENSE_CLAIM, dr: '6000', cr: '2000', tax: '1250' },
      { code: 'RULE_INV_REC', name: 'Inventory Valuation Receipt (GRN)', eventType: PostingEventType.INVENTORY_RECEIPT, dr: '1200', cr: '2150' },
      { code: 'RULE_INV_ISS', name: 'Inventory Valuation Issue (COGS)', eventType: PostingEventType.INVENTORY_ISSUE, dr: '5000', cr: '1200' },
      { code: 'RULE_INV_ADJ', name: 'Inventory Adjustment & Count Variance', eventType: PostingEventType.INVENTORY_ADJUSTMENT, dr: '1200', cr: '6200' },
      { code: 'RULE_CUST_REF', name: 'Customer Refund Disbursement', eventType: PostingEventType.CUSTOMER_REFUND, dr: '4100', cr: '1010', tax: '2100' },
      { code: 'RULE_SUP_REF', name: 'Supplier Refund / Return Valuation', eventType: PostingEventType.SUPPLIER_REFUND, dr: '2150', cr: '1200' },
      { code: 'RULE_CUST_CN', name: 'Customer Credit Note', eventType: PostingEventType.CUSTOMER_CREDIT_NOTE, dr: '4100', cr: '1100', tax: '2100' },
      { code: 'RULE_VEND_CN', name: 'Vendor Credit Note', eventType: PostingEventType.VENDOR_CREDIT_NOTE, dr: '2000', cr: '2150', tax: '1250' },
      { code: 'RULE_COMM_ACC', name: 'Salesperson Commission Accrual', eventType: PostingEventType.COMMISSION_ACCRUAL, dr: '6100', cr: '2200' },
      { code: 'RULE_COMM_PAY', name: 'Salesperson Commission Payout', eventType: PostingEventType.COMMISSION_PAYOUT, dr: '2200', cr: '1010' },
    ];

    for (const rule of defaultRules) {
      const exists = await tx.accountingPostingRule.findUnique({
        where: { companyId_code: { companyId: params.companyId, code: rule.code } },
      });
      if (!exists) {
        await tx.accountingPostingRule.create({
          data: {
            tenantId: params.tenantId,
            companyId: params.companyId,
            code: rule.code,
            name: rule.name,
            eventType: rule.eventType,
            debitAccountId: accountByCode.get(rule.dr)!,
            creditAccountId: accountByCode.get(rule.cr)!,
            taxAccountId: rule.tax ? accountByCode.get(rule.tax)! : null,
            secondaryDebitAccountId: rule.secDr ? accountByCode.get(rule.secDr)! : null,
            secondaryCreditAccountId: rule.secCr ? accountByCode.get(rule.secCr)! : null,
            autoPost: true,
            isActive: true,
          },
        });
      }
    }

    await this.recordFinancialAuditInTx(tx, {
      tenantId: params.tenantId,
      companyId: params.companyId,
      actorUserId: params.userId,
      action: 'ACCOUNTING_BOOTSTRAP',
      entityType: 'company',
      entityId: params.companyId,
      afterState: { accountsSeeded: DEFAULT_CHART_OF_ACCOUNTS.length, fiscalYearCode: fyCode },
      correlationId: params.correlationId,
    });

    return { companyId: params.companyId, fiscalYear: fy, accountCount: accountByCode.size };
  }

  async getActivePostingRule(
    tx: Prisma.TransactionClient,
    companyId: string,
    eventType: PostingEventType,
  ) {
    const rule = await tx.accountingPostingRule.findFirst({
      where: { companyId, eventType, isActive: true },
    });
    if (!rule) {
      throw new BadRequestException(
        `No active posting rule configured for '${eventType}'. Initialize COA & posting rules first.`,
      );
    }
    return rule;
  }

  async dispatchEvents(events: CommittedDomainEventRef[]): Promise<void> {
    for (const evt of events) {
      await this.domainEventsService.dispatchCommittedEvent(evt);
    }
  }
}
