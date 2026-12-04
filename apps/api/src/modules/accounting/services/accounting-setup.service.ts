import {
  BadRequestException,
  ConflictException,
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
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertRecordScopeAccess,
  buildScopedCompanyFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AccountQueryDto,
  AccountingScopeQueryDto,
  BootstrapAccountingDto,
  CloseFiscalPeriodDto,
  ConfigureTaxAccountsDto,
  CreateAccountDto,
  CreateFiscalYearDto,
  UpdateAccountDto,
  UpsertExchangeRateDto,
  UpsertPostingRuleDto,
} from '../dto/accounting.dto';
import { roundMoney, roundRate } from '../utils/accounting-math';
import {
  AccountingLedgerService,
  CommittedDomainEventRef,
} from './accounting-ledger.service';

@Injectable()
export class AccountingSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly ledgerService: AccountingLedgerService,
  ) {}

  async bootstrap(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: BootstrapAccountingDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_MANAGE,
      { companyId: dto.companyId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      (tx) =>
        this.ledgerService.bootstrapCompanyCoaAndRulesInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          userId: actor.userId,
          fiscalYear: dto.fiscalYear,
          correlationId: meta.requestId,
        }),
    );
  }

  async listAccounts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.account.findMany({
          where: {
            tenantId,
            ...companyFilter,
            ...(query.accountType ? { accountType: query.accountType } : {}),
            ...(query.activeOnly ? { isActive: true } : {}),
          },
          include: { parent: { select: { id: true, code: true, name: true } } },
          orderBy: { code: 'asc' },
        }),
    );
  }

  async createAccount(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateAccountDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_MANAGE,
      { companyId: dto.companyId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const company = await tx.company.findFirst({
          where: { id: dto.companyId, tenantId, deletedAt: null },
        });
        if (!company) throw new NotFoundException('Company not found in tenant');

        const dup = await tx.account.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code.trim().toUpperCase() } },
        });
        if (dup) throw new ConflictException(`Account code '${dto.code}' already exists`);

        if (dto.parentId) {
          const parent = await tx.account.findFirst({
            where: { id: dto.parentId, companyId: dto.companyId, tenantId },
          });
          if (!parent) throw new NotFoundException('Parent GL account was not found');
        }

        const account = await tx.account.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            parentId: dto.parentId ?? null,
            code: dto.code.trim().toUpperCase(),
            name: dto.name.trim(),
            accountType: dto.accountType,
            accountSubType: dto.accountSubType ?? AccountSubType.OTHER_ASSET,
            normalBalance: dto.normalBalance,
            cashFlowCategory: dto.cashFlowCategory ?? CashFlowCategory.OPERATING,
            currency: dto.currency?.toUpperCase() ?? company.baseCurrency,
            allowPosting: dto.allowPosting ?? true,
            isActive: true,
            description: dto.description?.trim() ?? null,
          },
          include: { parent: { select: { id: true, code: true, name: true } } },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          actorUserId: actor.userId,
          action: 'ACCOUNT_CREATED',
          entityType: 'account',
          entityId: account.id,
          afterState: { code: account.code, name: account.name, accountType: account.accountType },
          correlationId: meta.requestId,
        });

        return account;
      },
    );
  }

  async updateAccount(
    tenantId: string,
    accountId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateAccountDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.account.findFirst({ where: { id: accountId, tenantId } });
      if (!existing) throw new NotFoundException('GL account was not found');

      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_COA_MANAGE,
        { companyId: existing.companyId },
      );

      const updated = await tx.account.update({
        where: { id: accountId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.allowPosting !== undefined ? { allowPosting: dto.allowPosting } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() ?? null } : {}),
        },
      });

      await this.ledgerService.recordFinancialAuditInTx(tx, {
        tenantId,
        companyId: existing.companyId,
        actorUserId: actor.userId,
        action: 'ACCOUNT_UPDATED',
        entityType: 'account',
        entityId: accountId,
        beforeState: { name: existing.name, isActive: existing.isActive, allowPosting: existing.allowPosting },
        afterState: { name: updated.name, isActive: updated.isActive, allowPosting: updated.allowPosting },
        correlationId: meta.requestId,
      });

      return updated;
    });
  }

  async configureTaxAccounts(
    tenantId: string,
    taxRateId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ConfigureTaxAccountsDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_MANAGE,
      { companyId: dto.companyId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const tax = await tx.taxRate.findFirst({
          where: { id: taxRateId, companyId: dto.companyId, tenantId },
        });
        if (!tax) throw new NotFoundException('Tax rate was not found in company');

        for (const accId of [dto.outputAccountId, dto.inputAccountId]) {
          if (accId) {
            const acc = await tx.account.findFirst({
              where: { id: accId, companyId: dto.companyId, isActive: true },
            });
            if (!acc) throw new NotFoundException(`Tax GL account '${accId}' not found in company`);
          }
        }

        const updated = await tx.taxRate.update({
          where: { id: tax.id },
          data: {
            ...(dto.outputAccountId !== undefined ? { outputAccountId: dto.outputAccountId } : {}),
            ...(dto.inputAccountId !== undefined ? { inputAccountId: dto.inputAccountId } : {}),
          },
          include: {
            outputAccount: { select: { id: true, code: true, name: true } },
            inputAccount: { select: { id: true, code: true, name: true } },
          },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          actorUserId: actor.userId,
          action: 'TAX_ACCOUNTS_CONFIGURED',
          entityType: 'tax_rate',
          entityId: tax.id,
          afterState: {
            outputAccountId: updated.outputAccountId,
            inputAccountId: updated.inputAccountId,
          },
          correlationId: meta.requestId,
        });

        return updated;
      },
    );
  }

  async listExchangeRates(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.currencyExchangeRate.findMany({
          where: { tenantId, ...companyFilter },
          orderBy: [{ effectiveDate: 'desc' }, { fromCurrency: 'asc' }],
        }),
    );
  }

  async upsertExchangeRate(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpsertExchangeRateDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_MANAGE,
      { companyId: dto.companyId },
    );

    const effDate = dto.effectiveDate ? new Date(dto.effectiveDate) : new Date();
    const fromCurr = dto.fromCurrency.trim().toUpperCase();
    const toCurr = dto.toCurrency.trim().toUpperCase();
    if (fromCurr === toCurr) {
      throw new BadRequestException('Source and target currency cannot be identical');
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const rate = await tx.currencyExchangeRate.upsert({
          where: {
            companyId_fromCurrency_toCurrency_effectiveDate: {
              companyId: dto.companyId,
              fromCurrency: fromCurr,
              toCurrency: toCurr,
              effectiveDate: effDate,
            },
          },
          create: {
            tenantId,
            companyId: dto.companyId,
            fromCurrency: fromCurr,
            toCurrency: toCurr,
            rate: roundRate(dto.rate),
            effectiveDate: effDate,
            source: 'MANUAL',
            createdByUserId: actor.userId,
          },
          update: {
            rate: roundRate(dto.rate),
          },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          actorUserId: actor.userId,
          action: 'EXCHANGE_RATE_SET',
          entityType: 'currency_exchange_rate',
          entityId: rate.id,
          afterState: { fromCurrency: fromCurr, toCurrency: toCurr, rate: Number(rate.rate) },
          correlationId: meta.requestId,
        });

        return rate;
      },
    );
  }

  async listFiscalPeriods(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_PERIOD_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.fiscalPeriod.findMany({
          where: { tenantId, ...companyFilter },
          include: { fiscalYear: { select: { id: true, code: true, name: true, status: true } } },
          orderBy: [{ startDate: 'asc' }],
        }),
    );
  }

  async createFiscalYear(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateFiscalYearDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_PERIOD_MANAGE,
      { companyId: dto.companyId },
    );

    const code = `FY${dto.year}`;
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const dup = await tx.fiscalYear.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code } },
        });
        if (dup) throw new ConflictException(`Fiscal year '${code}' already exists`);

        const fy = await tx.fiscalYear.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code,
            name: `Fiscal Year ${dto.year}`,
            startDate: new Date(Date.UTC(dto.year, 0, 1, 0, 0, 0, 0)),
            endDate: new Date(Date.UTC(dto.year, 11, 31, 23, 59, 59, 999)),
            status: FiscalPeriodStatus.OPEN,
          },
        });
        const periods = [];
        for (let m = 0; m < 12; m++) {
          const pNum = m + 1;
          const p = await tx.fiscalPeriod.create({
            data: {
              tenantId,
              companyId: dto.companyId,
              fiscalYearId: fy.id,
              periodNumber: pNum,
              code: `${dto.year}-${String(pNum).padStart(2, '0')}`,
              name: `${dto.year} Period ${String(pNum).padStart(2, '0')}`,
              startDate: new Date(Date.UTC(dto.year, m, 1, 0, 0, 0, 0)),
              endDate: new Date(Date.UTC(dto.year, m + 1, 0, 23, 59, 59, 999)),
              status: FiscalPeriodStatus.OPEN,
            },
          });
          periods.push(p);
        }

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          actorUserId: actor.userId,
          action: 'FISCAL_YEAR_CREATED',
          entityType: 'fiscal_year',
          entityId: fy.id,
          afterState: { code: fy.code, periodCount: periods.length },
          correlationId: meta.requestId,
        });

        return { fiscalYear: fy, periods };
      },
    );
  }

  /**
   * Closes an open Fiscal Period:
   * 1. Rejects if unposted (DRAFT / PENDING_APPROVAL / APPROVED) journals remain inside the period.
   * 2. Aggregates net P&L balances (Revenue - Expense) recorded in the period.
   * 3. Posts a closing journal transferring Net Income/Loss into Retained Earnings (3100).
   * 4. Marks FiscalPeriod status = CLOSED so future postings to that date range fail.
   */
  async closeFiscalPeriod(
    tenantId: string,
    periodId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CloseFiscalPeriodDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const period = await tx.fiscalPeriod.findFirst({
          where: { id: periodId, tenantId },
        });
        if (!period) throw new NotFoundException('Fiscal period was not found');

        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.ACCOUNTING_PERIOD_MANAGE,
          { companyId: period.companyId },
        );

        if (period.status === FiscalPeriodStatus.CLOSED || period.status === FiscalPeriodStatus.LOCKED) {
          throw new BadRequestException(`Fiscal period '${period.code}' is already ${period.status}`);
        }

        const unpostedCount = await tx.journalEntry.count({
          where: {
            fiscalPeriodId: period.id,
            status: {
              in: [
                JournalEntryStatus.DRAFT,
                JournalEntryStatus.PENDING_APPROVAL,
                JournalEntryStatus.APPROVED,
              ],
            },
          },
        });
        if (unpostedCount > 0) {
          throw new BadRequestException(
            `Cannot close period '${period.code}': ${unpostedCount} unposted journal(s) remain`,
          );
        }

        await tx.fiscalPeriod.update({
          where: { id: period.id },
          data: { status: FiscalPeriodStatus.CLOSING },
        });

        const retainedAccount = dto.retainedEarningsAccountId
          ? await tx.account.findFirst({
              where: { id: dto.retainedEarningsAccountId, companyId: period.companyId, isActive: true },
            })
          : await tx.account.findFirst({
              where: {
                companyId: period.companyId,
                accountSubType: AccountSubType.RETAINED_EARNINGS,
                isActive: true,
              },
            });
        if (!retainedAccount) {
          throw new BadRequestException(
            'Retained Earnings equity account is required to close a fiscal period',
          );
        }

        // Aggregate nominal P&L balances posted inside this fiscal period
        const glRows = await tx.generalLedgerEntry.findMany({
          where: { companyId: period.companyId, fiscalPeriodId: period.id },
          include: { account: { select: { id: true, code: true, name: true, accountType: true } } },
        });

        const nominalTotals = new Map<string, { accountType: AccountType; code: string; netBase: number }>();
        for (const row of glRows) {
          if (
            row.account.accountType !== AccountType.REVENUE &&
            row.account.accountType !== AccountType.EXPENSE
          ) {
            continue;
          }
          const curr = nominalTotals.get(row.accountId) ?? {
            accountType: row.account.accountType,
            code: row.account.code,
            netBase: 0,
          };
          // netBase = baseDebit - baseCredit
          curr.netBase = roundMoney(
            curr.netBase + (Number(row.baseDebitAmount) - Number(row.baseCreditAmount)),
          );
          nominalTotals.set(row.accountId, curr);
        }

        const closingLines: Array<{
          accountId: string;
          description: string;
          debitAmount: number;
          creditAmount: number;
        }> = [];

        let retainedNetCreditDelta = 0; // positive = Net Profit Credited to Retained Earnings
        for (const [accId, item] of nominalTotals.entries()) {
          if (item.netBase === 0) continue;
          if (item.netBase < 0) {
            // Account has net credit balance -> Debit to zero it out
            const amt = roundMoney(Math.abs(item.netBase));
            closingLines.push({
              accountId: accId,
              description: `Close nominal account ${item.code}`,
              debitAmount: amt,
              creditAmount: 0,
            });
            retainedNetCreditDelta = roundMoney(retainedNetCreditDelta + amt);
          } else {
            // Account has net debit balance -> Credit to zero it out
            const amt = roundMoney(item.netBase);
            closingLines.push({
              accountId: accId,
              description: `Close nominal account ${item.code}`,
              debitAmount: 0,
              creditAmount: amt,
            });
            retainedNetCreditDelta = roundMoney(retainedNetCreditDelta - amt);
          }
        }

        let closingJournalId: string | null = null;
        const committedEvents: CommittedDomainEventRef[] = [];

        if (closingLines.length > 0 && retainedNetCreditDelta !== 0) {
          if (retainedNetCreditDelta > 0) {
            closingLines.push({
              accountId: retainedAccount.id,
              description: `Net Income transfer for ${period.code}`,
              debitAmount: 0,
              creditAmount: roundMoney(retainedNetCreditDelta),
            });
          } else {
            closingLines.push({
              accountId: retainedAccount.id,
              description: `Net Loss transfer for ${period.code}`,
              debitAmount: roundMoney(Math.abs(retainedNetCreditDelta)),
              creditAmount: 0,
            });
          }
        }

        if (closingLines.length >= 2) {
          const company = await tx.company.findUnique({ where: { id: period.companyId } });
          const { entry, committedEvents: jeEvents } = await this.ledgerService.createAndPostJournalInTx(tx, {
            tenantId,
            companyId: period.companyId,
            entryDate: period.endDate,
            sourceType: JournalSourceType.PERIOD_CLOSE,
            sourceId: period.id,
            referenceNumber: period.code,
            description: `Period Closing Entry for ${period.code}`,
            currency: company?.baseCurrency ?? 'USD',
            exchangeRate: 1,
            requiresApproval: false,
            postImmediately: true,
            allowClosingPeriod: true,
            idempotencyKey: `CLOSE:${period.id}`,
            createdByUserId: actor.userId,
            correlationId: meta.requestId,
            lines: closingLines,
          });
          closingJournalId = entry.id;
          committedEvents.push(...jeEvents);
        }

        const closedPeriod = await tx.fiscalPeriod.update({
          where: { id: period.id },
          data: {
            status: FiscalPeriodStatus.CLOSED,
            closingJournalId,
            closedAt: new Date(),
            closedByUserId: actor.userId,
          },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: period.companyId,
          actorUserId: actor.userId,
          action: 'FISCAL_PERIOD_CLOSED',
          entityType: 'fiscal_period',
          entityId: period.id,
          beforeState: { status: period.status },
          afterState: {
            status: FiscalPeriodStatus.CLOSED,
            closingJournalId,
            netIncomeClosed: retainedNetCreditDelta,
          },
          correlationId: meta.requestId,
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: period.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'ACCOUNTING_PERIOD_CLOSED',
            resourceType: 'fiscal_period',
            resourceId: period.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        const periodEvt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: period.companyId,
          aggregateType: 'FISCAL_PERIOD',
          aggregateId: period.id,
          eventName: DOMAIN_EVENT_NAMES.ACCOUNTING_PERIOD_CLOSED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:CLOSE:${period.id}`,
          payload: {
            fiscalPeriodId: period.id,
            code: period.code,
            closingJournalId,
            netIncomeClosed: retainedNetCreditDelta,
          },
        });
        committedEvents.push(periodEvt);

        return { period: closedPeriod, closingJournalId, netIncomeClosed: retainedNetCreditDelta, committedEvents };
      },
    );

    await this.ledgerService.dispatchEvents(result.committedEvents);
    return {
      period: result.period,
      closingJournalId: result.closingJournalId,
      netIncomeClosed: result.netIncomeClosed,
    };
  }

  async lockFiscalPeriod(
    tenantId: string,
    periodId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const period = await tx.fiscalPeriod.findFirst({ where: { id: periodId, tenantId } });
      if (!period) throw new NotFoundException('Fiscal period was not found');
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.ACCOUNTING_PERIOD_MANAGE,
        { companyId: period.companyId },
      );
      if (period.status !== FiscalPeriodStatus.CLOSED) {
        throw new BadRequestException('Only CLOSED fiscal periods can be permanently LOCKED');
      }
      const locked = await tx.fiscalPeriod.update({
        where: { id: period.id },
        data: { status: FiscalPeriodStatus.LOCKED },
      });
      await this.ledgerService.recordFinancialAuditInTx(tx, {
        tenantId,
        companyId: period.companyId,
        actorUserId: actor.userId,
        action: 'FISCAL_PERIOD_LOCKED',
        entityType: 'fiscal_period',
        entityId: period.id,
        afterState: { status: FiscalPeriodStatus.LOCKED },
        correlationId: meta.requestId,
      });
      return locked;
    });
  }

  async listPostingRules(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_COA_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.accountingPostingRule.findMany({
          where: { tenantId, ...companyFilter },
          include: {
            debitAccount: { select: { id: true, code: true, name: true } },
            creditAccount: { select: { id: true, code: true, name: true } },
            taxAccount: { select: { id: true, code: true, name: true } },
          },
          orderBy: { eventType: 'asc' },
        }),
    );
  }

  async upsertPostingRule(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpsertPostingRuleDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_RULES_MANAGE,
      { companyId: dto.companyId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const checkIds = [
          dto.debitAccountId,
          dto.creditAccountId,
          dto.taxAccountId,
          dto.secondaryDebitAccountId,
          dto.secondaryCreditAccountId,
        ].filter((id): id is string => Boolean(id));

        const accs = await tx.account.findMany({
          where: { companyId: dto.companyId, id: { in: checkIds }, isActive: true, allowPosting: true },
        });
        if (accs.length !== new Set(checkIds).size) {
          throw new BadRequestException(
            'All posting rule accounts must be active, postable accounts within this company',
          );
        }

        const rule = await tx.accountingPostingRule.upsert({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code.trim().toUpperCase() } },
          create: {
            tenantId,
            companyId: dto.companyId,
            code: dto.code.trim().toUpperCase(),
            name: dto.name.trim(),
            eventType: dto.eventType,
            debitAccountId: dto.debitAccountId,
            creditAccountId: dto.creditAccountId,
            taxAccountId: dto.taxAccountId ?? null,
            secondaryDebitAccountId: dto.secondaryDebitAccountId ?? null,
            secondaryCreditAccountId: dto.secondaryCreditAccountId ?? null,
            requireApproval: dto.requireApproval ?? false,
            autoPost: dto.autoPost ?? true,
            isActive: true,
          },
          update: {
            name: dto.name.trim(),
            eventType: dto.eventType,
            debitAccountId: dto.debitAccountId,
            creditAccountId: dto.creditAccountId,
            taxAccountId: dto.taxAccountId ?? null,
            secondaryDebitAccountId: dto.secondaryDebitAccountId ?? null,
            secondaryCreditAccountId: dto.secondaryCreditAccountId ?? null,
            requireApproval: dto.requireApproval ?? false,
            autoPost: dto.autoPost ?? true,
          },
          include: {
            debitAccount: { select: { id: true, code: true, name: true } },
            creditAccount: { select: { id: true, code: true, name: true } },
            taxAccount: { select: { id: true, code: true, name: true } },
          },
        });

        await this.ledgerService.recordFinancialAuditInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          actorUserId: actor.userId,
          action: 'POSTING_RULE_SAVED',
          entityType: 'accounting_posting_rule',
          entityId: rule.id,
          afterState: { code: rule.code, eventType: rule.eventType },
          correlationId: meta.requestId,
        });

        return rule;
      },
    );
  }

  async listFinancialAuditLogs(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AccountingScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AUDIT_READ,
      query.companyId,
    );
    const limit = query.limit ?? 50;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.financialAuditLog.findMany({
          where: { tenantId, ...companyFilter },
          include: { actor: { select: { id: true, displayName: true, email: true } } },
          orderBy: { createdAt: 'desc' },
          take: limit,
        }),
    );
  }
}
