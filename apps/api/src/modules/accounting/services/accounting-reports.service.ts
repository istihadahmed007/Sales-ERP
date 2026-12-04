import { Injectable } from '@nestjs/common';
import { AccountSubType, AccountType, ArApDocumentStatus, CashFlowCategory } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { buildScopedLocationFilter } from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { RbacService } from '../../rbac/services/rbac.service';
import { FinancialReportQueryDto } from '../dto/accounting.dto';
import {
  computeAgingBucket,
  computeNaturalAccountBalance,
  roundMoney,
} from '../utils/accounting-math';

@Injectable()
export class AccountingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  async getGeneralLedger(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: FinancialReportQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
      query.companyId,
      query.branchId,
    );

    const postingDateFilter =
      query.fromDate || query.toDate
        ? {
            ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
            ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
          }
        : undefined;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const entries = await tx.generalLedgerEntry.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.accountId ? { accountId: query.accountId } : {}),
            ...(postingDateFilter ? { postingDate: postingDateFilter } : {}),
          },
          include: {
            account: {
              select: { id: true, code: true, name: true, accountType: true, normalBalance: true },
            },
            party: { select: { id: true, code: true, name: true } },
          },
          orderBy: [{ postingDate: 'asc' }, { createdAt: 'asc' }],
        });

        const runningByAcc = new Map<string, number>();
        return entries.map((row) => {
          const prev = runningByAcc.get(row.accountId) ?? 0;
          const delta = computeNaturalAccountBalance(
            row.account.accountType,
            row.account.normalBalance,
            Number(row.baseDebitAmount),
            Number(row.baseCreditAmount),
          );
          const runningBalance = roundMoney(prev + delta);
          runningByAcc.set(row.accountId, runningBalance);
          return {
            ...row,
            baseDebitAmount: Number(row.baseDebitAmount),
            baseCreditAmount: Number(row.baseCreditAmount),
            debitAmount: Number(row.debitAmount),
            creditAmount: Number(row.creditAmount),
            runningBalance,
          };
        });
      },
    );
  }

  async getTrialBalance(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: FinancialReportQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
      query.companyId,
      query.branchId,
    );
    const toDate = query.toDate ? new Date(query.toDate) : null;
    const fromDate = query.fromDate ? new Date(query.fromDate) : null;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const companyFilter = locationFilter.companyId ? { companyId: locationFilter.companyId } : {};
        const [accounts, glRows] = await Promise.all([
          tx.account.findMany({
            where: { tenantId, ...companyFilter },
            orderBy: { code: 'asc' },
          }),
          tx.generalLedgerEntry.findMany({
            where: {
              tenantId,
              ...locationFilter,
              ...(toDate ? { postingDate: { lte: toDate } } : {}),
            },
          }),
        ]);

        const map = new Map<
          string,
          { openingSigned: number; periodDebit: number; periodCredit: number; closingDebit: number; closingCredit: number }
        >();
        for (const row of glRows) {
          const rec = map.get(row.accountId) ?? {
            openingSigned: 0,
            periodDebit: 0,
            periodCredit: 0,
            closingDebit: 0,
            closingCredit: 0,
          };
          const bd = Number(row.baseDebitAmount);
          const bc = Number(row.baseCreditAmount);
          if (fromDate && new Date(row.postingDate) < fromDate) {
            rec.openingSigned = roundMoney(rec.openingSigned + (bd - bc));
          } else {
            rec.periodDebit = roundMoney(rec.periodDebit + bd);
            rec.periodCredit = roundMoney(rec.periodCredit + bc);
          }
          rec.closingDebit = roundMoney(rec.closingDebit + bd);
          rec.closingCredit = roundMoney(rec.closingCredit + bc);
          map.set(row.accountId, rec);
        }

        let totalDebitBalance = 0;
        let totalCreditBalance = 0;

        const rows = accounts
          .map((acc) => {
            const agg = map.get(acc.id);
            if (!agg) return null;
            const netClosing = roundMoney(agg.closingDebit - agg.closingCredit);
            const debitBalance = netClosing > 0 ? netClosing : 0;
            const creditBalance = netClosing < 0 ? roundMoney(Math.abs(netClosing)) : 0;
            totalDebitBalance = roundMoney(totalDebitBalance + debitBalance);
            totalCreditBalance = roundMoney(totalCreditBalance + creditBalance);
            return {
              accountId: acc.id,
              code: acc.code,
              name: acc.name,
              accountType: acc.accountType,
              normalBalance: acc.normalBalance,
              periodDebit: agg.periodDebit,
              periodCredit: agg.periodCredit,
              debitBalance,
              creditBalance,
            };
          })
          .filter((r): r is NonNullable<typeof r> => r !== null);

        return {
          rows,
          totalDebitBalance,
          totalCreditBalance,
          isBalanced: totalDebitBalance === totalCreditBalance,
        };
      },
    );
  }

  async getProfitAndLoss(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: FinancialReportQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
      query.companyId,
      query.branchId,
    );

    const dateRange =
      query.fromDate || query.toDate
        ? {
            ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
            ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
          }
        : undefined;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const rows = await tx.generalLedgerEntry.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(dateRange ? { postingDate: dateRange } : {}),
          },
          include: {
            account: {
              select: {
                id: true,
                code: true,
                name: true,
                accountType: true,
                accountSubType: true,
                normalBalance: true,
              },
            },
          },
        });

        const byAccount = new Map<
          string,
          {
            accountId: string;
            code: string;
            name: string;
            accountType: AccountType;
            accountSubType: AccountSubType;
            amount: number;
          }
        >();

        for (const r of rows) {
          // Exclude PERIOD_CLOSE entries so reporting reflects actual operational activity
          if (r.sourceType === 'PERIOD_CLOSE') continue;
          if (r.account.accountType !== AccountType.REVENUE && r.account.accountType !== AccountType.EXPENSE) {
            continue;
          }
          const curr = byAccount.get(r.accountId) ?? {
            accountId: r.accountId,
            code: r.account.code,
            name: r.account.name,
            accountType: r.account.accountType,
            accountSubType: r.account.accountSubType,
            amount: 0,
          };
          const bd = Number(r.baseDebitAmount);
          const bc = Number(r.baseCreditAmount);
          // Revenue expressed positive = credit - debit; Expense expressed positive = debit - credit
          const signed = r.account.accountType === AccountType.REVENUE ? bc - bd : bd - bc;
          curr.amount = roundMoney(curr.amount + signed);
          byAccount.set(r.accountId, curr);
        }

        const items = Array.from(byAccount.values()).sort((a, b) => a.code.localeCompare(b.code));
        const revenueAccounts = items.filter((i) => i.accountType === AccountType.REVENUE);
        const cogsAccounts = items.filter(
          (i) => i.accountType === AccountType.EXPENSE && i.accountSubType === AccountSubType.COGS,
        );
        const operatingExpenseAccounts = items.filter(
          (i) => i.accountType === AccountType.EXPENSE && i.accountSubType !== AccountSubType.COGS,
        );

        const totalRevenue = roundMoney(revenueAccounts.reduce((s, r) => s + r.amount, 0));
        const totalCogs = roundMoney(cogsAccounts.reduce((s, r) => s + r.amount, 0));
        const grossProfit = roundMoney(totalRevenue - totalCogs);
        const totalOperatingExpenses = roundMoney(operatingExpenseAccounts.reduce((s, r) => s + r.amount, 0));
        const netIncome = roundMoney(grossProfit - totalOperatingExpenses);

        return {
          revenueAccounts,
          cogsAccounts,
          operatingExpenseAccounts,
          totalRevenue,
          totalCogs,
          grossProfit,
          totalOperatingExpenses,
          netIncome,
        };
      },
    );
  }

  async getBalanceSheet(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: FinancialReportQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
      query.companyId,
      query.branchId,
    );
    const asOfDate = query.toDate ? new Date(query.toDate) : null;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const glRows = await tx.generalLedgerEntry.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(asOfDate ? { postingDate: { lte: asOfDate } } : {}),
          },
          include: {
            account: {
              select: {
                id: true,
                code: true,
                name: true,
                accountType: true,
                accountSubType: true,
              },
            },
          },
        });

        const assetMap = new Map<string, { accountId: string; code: string; name: string; subType: AccountSubType; balance: number }>();
        const liabMap = new Map<string, { accountId: string; code: string; name: string; subType: AccountSubType; balance: number }>();
        const eqMap = new Map<string, { accountId: string; code: string; name: string; subType: AccountSubType; balance: number }>();

        let unclosedNetIncome = 0;

        for (const r of glRows) {
          const bd = Number(r.baseDebitAmount);
          const bc = Number(r.baseCreditAmount);

          if (r.account.accountType === AccountType.REVENUE || r.account.accountType === AccountType.EXPENSE) {
            // Includes PERIOD_CLOSE debits/credits on nominal accounts, so already-closed nominal entries net to 0!
            unclosedNetIncome = roundMoney(unclosedNetIncome + (bc - bd));
            continue;
          }

          if (r.account.accountType === AccountType.ASSET) {
            const curr = assetMap.get(r.accountId) ?? {
              accountId: r.accountId,
              code: r.account.code,
              name: r.account.name,
              subType: r.account.accountSubType,
              balance: 0,
            };
            curr.balance = roundMoney(curr.balance + (bd - bc));
            assetMap.set(r.accountId, curr);
          } else if (r.account.accountType === AccountType.LIABILITY) {
            const curr = liabMap.get(r.accountId) ?? {
              accountId: r.accountId,
              code: r.account.code,
              name: r.account.name,
              subType: r.account.accountSubType,
              balance: 0,
            };
            curr.balance = roundMoney(curr.balance + (bc - bd));
            liabMap.set(r.accountId, curr);
          } else if (r.account.accountType === AccountType.EQUITY) {
            const curr = eqMap.get(r.accountId) ?? {
              accountId: r.accountId,
              code: r.account.code,
              name: r.account.name,
              subType: r.account.accountSubType,
              balance: 0,
            };
            curr.balance = roundMoney(curr.balance + (bc - bd));
            eqMap.set(r.accountId, curr);
          }
        }

        const assets = Array.from(assetMap.values()).sort((a, b) => a.code.localeCompare(b.code));
        const liabilities = Array.from(liabMap.values()).sort((a, b) => a.code.localeCompare(b.code));
        const equity = Array.from(eqMap.values()).sort((a, b) => a.code.localeCompare(b.code));

        const totalAssets = roundMoney(assets.reduce((s, a) => s + a.balance, 0));
        const totalLiabilities = roundMoney(liabilities.reduce((s, l) => s + l.balance, 0));
        const postedEquity = roundMoney(equity.reduce((s, e) => s + e.balance, 0));
        const totalEquity = roundMoney(postedEquity + unclosedNetIncome);
        const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity);

        return {
          assets,
          liabilities,
          equity,
          currentPeriodNetIncome: unclosedNetIncome,
          totalAssets,
          totalLiabilities,
          totalEquity,
          totalLiabilitiesAndEquity,
          isBalanced: totalAssets === totalLiabilitiesAndEquity,
          balanceDifference: roundMoney(totalAssets - totalLiabilitiesAndEquity),
        };
      },
    );
  }

  async getCashFlowStatement(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: FinancialReportQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
      query.companyId,
      query.branchId,
    );
    const fromDate = query.fromDate ? new Date(query.fromDate) : null;
    const toDate = query.toDate ? new Date(query.toDate) : null;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const glRows = await tx.generalLedgerEntry.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(toDate ? { postingDate: { lte: toDate } } : {}),
          },
          include: {
            account: {
              select: {
                id: true,
                code: true,
                name: true,
                accountType: true,
                accountSubType: true,
                cashFlowCategory: true,
              },
            },
          },
        });

        let openingCash = 0;
        let closingCash = 0;
        let operatingNetIncome = 0;
        let workingCapitalChange = 0;
        let investingCashFlow = 0;
        let financingCashFlow = 0;

        for (const r of glRows) {
          const bd = Number(r.baseDebitAmount);
          const bc = Number(r.baseCreditAmount);
          const isCashAccount =
            r.account.cashFlowCategory === CashFlowCategory.CASH_EQUIVALENT ||
            r.account.accountSubType === AccountSubType.CASH ||
            r.account.accountSubType === AccountSubType.BANK;

          const pDate = new Date(r.postingDate);
          const inWindow = !fromDate || pDate >= fromDate;

          if (isCashAccount) {
            if (!inWindow) {
              openingCash = roundMoney(openingCash + (bd - bc));
            }
            closingCash = roundMoney(closingCash + (bd - bc));
            continue;
          }

          if (!inWindow || r.sourceType === 'PERIOD_CLOSE') continue;

          if (r.account.accountType === AccountType.REVENUE || r.account.accountType === AccountType.EXPENSE) {
            operatingNetIncome = roundMoney(operatingNetIncome + (bc - bd));
            continue;
          }

          // Cash effect of non-cash balance sheet account changes = credit - debit
          const cashImpact = roundMoney(bc - bd);
          if (r.account.cashFlowCategory === CashFlowCategory.INVESTING) {
            investingCashFlow = roundMoney(investingCashFlow + cashImpact);
          } else if (r.account.cashFlowCategory === CashFlowCategory.FINANCING) {
            financingCashFlow = roundMoney(financingCashFlow + cashImpact);
          } else if (r.account.cashFlowCategory === CashFlowCategory.OPERATING) {
            workingCapitalChange = roundMoney(workingCapitalChange + cashImpact);
          }
        }

        const operatingCashFlow = roundMoney(operatingNetIncome + workingCapitalChange);
        const netCashChange = roundMoney(operatingCashFlow + investingCashFlow + financingCashFlow);
        const actualCashDelta = roundMoney(closingCash - openingCash);

        return {
          operatingActivities: {
            netIncome: operatingNetIncome,
            workingCapitalAdjustments: workingCapitalChange,
            netCashFromOperating: operatingCashFlow,
          },
          investingActivities: {
            netCashFromInvesting: investingCashFlow,
          },
          financingActivities: {
            netCashFromFinancing: financingCashFlow,
          },
          openingCashBalance: openingCash,
          netCashChange,
          closingCashBalance: closingCash,
          reconcilesWithCashLedger: netCashChange === actualCashDelta,
        };
      },
    );
  }

  async getAgingReport(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: FinancialReportQueryDto,
  ) {
    const arFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AR_READ,
      query.companyId,
      query.branchId,
    );
    const apFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.ACCOUNTING_AP_READ,
      query.companyId,
      query.branchId,
    );
    const asOf = query.toDate ? new Date(query.toDate) : new Date();

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [openAr, openAp] = await Promise.all([
          tx.arInvoice.findMany({
            where: {
              tenantId,
              ...arFilter,
              status: { in: [ArApDocumentStatus.OPEN, ArApDocumentStatus.PARTIALLY_PAID] },
            },
            include: { party: { select: { id: true, code: true, name: true } } },
          }),
          tx.apBill.findMany({
            where: {
              tenantId,
              ...apFilter,
              status: { in: [ArApDocumentStatus.OPEN, ArApDocumentStatus.PARTIALLY_PAID] },
            },
            include: { party: { select: { id: true, code: true, name: true } } },
          }),
        ]);

        const makeBuckets = () => ({
          CURRENT: 0,
          DAYS_1_30: 0,
          DAYS_31_60: 0,
          DAYS_61_90: 0,
          DAYS_90_PLUS: 0,
          TOTAL: 0,
        });

        const arBuckets = makeBuckets();
        for (const doc of openAr) {
          const bal = roundMoney(Number(doc.balanceAmount) * Number(doc.exchangeRate));
          const bucket = computeAgingBucket(new Date(doc.dueDate), asOf);
          arBuckets[bucket] = roundMoney(arBuckets[bucket] + bal);
          arBuckets.TOTAL = roundMoney(arBuckets.TOTAL + bal);
        }

        const apBuckets = makeBuckets();
        for (const doc of openAp) {
          const bal = roundMoney(Number(doc.balanceAmount) * Number(doc.exchangeRate));
          const bucket = computeAgingBucket(new Date(doc.dueDate), asOf);
          apBuckets[bucket] = roundMoney(apBuckets[bucket] + bal);
          apBuckets.TOTAL = roundMoney(apBuckets.TOTAL + bal);
        }

        return {
          asOfDate: asOf.toISOString(),
          receivables: {
            count: openAr.length,
            buckets: arBuckets,
            openItems: openAr,
          },
          payables: {
            count: openAp.length,
            buckets: apBuckets,
            openItems: openAp,
          },
        };
      },
    );
  }
}
