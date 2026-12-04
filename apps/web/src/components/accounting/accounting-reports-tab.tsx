'use client';

import { useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  AgingReport,
  BalanceSheetReport,
  CashFlowReport,
  FinancialAuditLogRecord,
  formatMoney,
  GeneralLedgerRow,
  GlAccountRecord,
  ProfitAndLossReport,
  TrialBalanceReport,
} from '@/lib/accounting-client';
import { apiRequest } from '@/lib/crm-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  baseCurrency: string;
  accounts: GlAccountRecord[];
  trialBalance: TrialBalanceReport | null;
  profitAndLoss: ProfitAndLossReport | null;
  balanceSheet: BalanceSheetReport | null;
  cashFlow: CashFlowReport | null;
  generalLedger: GeneralLedgerRow[];
  aging: AgingReport | null;
  auditLogs: FinancialAuditLogRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

type ReportSection =
  | 'pnl'
  | 'balance_sheet'
  | 'cash_flow'
  | 'trial_balance'
  | 'aging'
  | 'general_ledger'
  | 'audit';

const AGING_BUCKETS: Array<[keyof AgingReport['receivables']['buckets'], string]> = [
  ['CURRENT', 'Current'],
  ['DAYS_1_30', '1-30 Days'],
  ['DAYS_31_60', '31-60 Days'],
  ['DAYS_61_90', '61-90 Days'],
  ['DAYS_90_PLUS', '90+ Days'],
  ['TOTAL', 'Total Open'],
];

export function AccountingReportsTab({
  accessToken,
  tenantId,
  companyId,
  baseCurrency,
  accounts,
  trialBalance,
  profitAndLoss,
  balanceSheet,
  cashFlow,
  generalLedger,
  aging,
  auditLogs,
  onNotify,
}: Props) {
  const [section, setSection] = useState<ReportSection>('pnl');
  const [glAccountId, setGlAccountId] = useState('');
  const [filteredGl, setFilteredGl] = useState<GeneralLedgerRow[] | null>(null);
  const [loadingGl, setLoadingGl] = useState(false);

  const visibleGlRows = filteredGl ?? generalLedger;

  async function handleFilterGeneralLedger(accountId: string) {
    setGlAccountId(accountId);
    if (!companyId) return;
    setLoadingGl(true);
    try {
      const qs = new URLSearchParams({ companyId });
      if (accountId) qs.set('accountId', accountId);
      const rows = await apiRequest<GeneralLedgerRow[]>(
        accessToken,
        `/tenants/${tenantId}/accounting/reports/general-ledger?${qs.toString()}`,
      );
      setFilteredGl(rows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to filter General Ledger', 'err');
    } finally {
      setLoadingGl(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Ledger KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Net Income (P&amp;L)</span>
            <BarChart3 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900">
            {formatMoney(profitAndLoss?.netIncome ?? 0, baseCurrency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Revenue {formatMoney(profitAndLoss?.totalRevenue ?? 0, baseCurrency)} · COGS{' '}
            {formatMoney(profitAndLoss?.totalCogs ?? 0, baseCurrency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Assets (Balance Sheet)</span>
            <Scale className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900">
            {formatMoney(balanceSheet?.totalAssets ?? 0, baseCurrency)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs">
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                balanceSheet?.isBalanced !== false
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              {balanceSheet?.isBalanced !== false ? 'Assets = L + E Balanced' : 'Out of Balance'}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Closing Cash (Cash Flow)</span>
            <Activity className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900">
            {formatMoney(cashFlow?.closingCashBalance ?? 0, baseCurrency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Operating {formatMoney(cashFlow?.operatingActivities.netCashFromOperating ?? 0, baseCurrency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Open AR / AP Subledger</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-lg font-semibold text-slate-900">
            AR {formatMoney(aging?.receivables.buckets.TOTAL ?? 0, baseCurrency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            AP {formatMoney(aging?.payables.buckets.TOTAL ?? 0, baseCurrency)} · TB{' '}
            {trialBalance?.isBalanced !== false ? 'Balanced' : 'Unbalanced'}
          </p>
        </div>
      </div>

      {/* Report Navigation Pills */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
        {(
          [
            ['pnl', 'Profit & Loss', BarChart3],
            ['balance_sheet', 'Balance Sheet', Scale],
            ['cash_flow', 'Cash Flow', Activity],
            ['trial_balance', 'Trial Balance', FileSpreadsheet],
            ['aging', 'AR / AP Aging', Clock],
            ['general_ledger', 'General Ledger', BookOpen],
            ['audit', 'Financial Audit Trail', ShieldCheck],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              section === id
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Profit & Loss */}
      {section === 'pnl' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">
            Income Statement (Profit &amp; Loss from Posted General Ledger)
          </h3>
          {!profitAndLoss ? (
            <p className="mt-3 text-xs text-slate-500">No posted revenue or expense entries yet.</p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Revenue
                </h4>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {profitAndLoss.revenueAccounts.length === 0 ? (
                    <p className="py-2 text-slate-400">No revenue postings</p>
                  ) : (
                    profitAndLoss.revenueAccounts.map((row) => (
                      <div key={row.accountId} className="flex justify-between py-1.5">
                        <span className="text-slate-700">
                          {row.code} · {row.name}
                        </span>
                        <span className="font-medium text-slate-900">
                          {formatMoney(row.amount, baseCurrency)}
                        </span>
                      </div>
                    ))
                  )}
                  <div className="flex justify-between pt-2 font-semibold text-emerald-700">
                    <span>Total Revenue</span>
                    <span>{formatMoney(profitAndLoss.totalRevenue, baseCurrency)}</span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Cost of Goods Sold
                </h4>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {profitAndLoss.cogsAccounts.length === 0 ? (
                    <p className="py-2 text-slate-400">No COGS postings</p>
                  ) : (
                    profitAndLoss.cogsAccounts.map((row) => (
                      <div key={row.accountId} className="flex justify-between py-1.5">
                        <span className="text-slate-700">
                          {row.code} · {row.name}
                        </span>
                        <span className="font-medium text-slate-900">
                          {formatMoney(row.amount, baseCurrency)}
                        </span>
                      </div>
                    ))
                  )}
                  <div className="flex justify-between pt-2 font-semibold text-slate-900">
                    <span>Gross Profit</span>
                    <span>{formatMoney(profitAndLoss.grossProfit, baseCurrency)}</span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Operating Expenses &amp; Net Income
                </h4>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {profitAndLoss.operatingExpenseAccounts.length === 0 ? (
                    <p className="py-2 text-slate-400">No operating expense postings</p>
                  ) : (
                    profitAndLoss.operatingExpenseAccounts.map((row) => (
                      <div key={row.accountId} className="flex justify-between py-1.5">
                        <span className="text-slate-700">
                          {row.code} · {row.name}
                        </span>
                        <span className="font-medium text-slate-900">
                          {formatMoney(row.amount, baseCurrency)}
                        </span>
                      </div>
                    ))
                  )}
                  <div className="flex justify-between pt-2 font-semibold text-slate-800">
                    <span>Total Operating Expenses</span>
                    <span>{formatMoney(profitAndLoss.totalOperatingExpenses, baseCurrency)}</span>
                  </div>
                  <div className="flex justify-between pt-2 text-sm font-bold text-slate-900">
                    <span>Net Income</span>
                    <span>{formatMoney(profitAndLoss.netIncome, baseCurrency)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Balance Sheet */}
      {section === 'balance_sheet' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Balance Sheet (Assets = Liabilities + Equity)
            </h3>
            {balanceSheet && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  balanceSheet.isBalanced
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {balanceSheet.isBalanced
                  ? 'Balanced (Diff: 0.00)'
                  : `Diff: ${balanceSheet.balanceDifference}`}
              </span>
            )}
          </div>
          {balanceSheet && (
            <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-3 text-xs">
              <div>
                <h4 className="font-semibold uppercase tracking-wide text-slate-500">Assets</h4>
                <div className="mt-2 divide-y divide-slate-100">
                  {balanceSheet.assets.map((row) => (
                    <div key={row.accountId} className="flex justify-between py-1.5">
                      <span>
                        {row.code} · {row.name}
                      </span>
                      <span className="font-medium">{formatMoney(row.balance, baseCurrency)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-2 font-semibold text-slate-900">
                    <span>Total Assets</span>
                    <span>{formatMoney(balanceSheet.totalAssets, baseCurrency)}</span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-semibold uppercase tracking-wide text-slate-500">Liabilities</h4>
                <div className="mt-2 divide-y divide-slate-100">
                  {balanceSheet.liabilities.map((row) => (
                    <div key={row.accountId} className="flex justify-between py-1.5">
                      <span>
                        {row.code} · {row.name}
                      </span>
                      <span className="font-medium">{formatMoney(row.balance, baseCurrency)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-2 font-semibold text-slate-900">
                    <span>Total Liabilities</span>
                    <span>{formatMoney(balanceSheet.totalLiabilities, baseCurrency)}</span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-semibold uppercase tracking-wide text-slate-500">Equity</h4>
                <div className="mt-2 divide-y divide-slate-100">
                  {balanceSheet.equity.map((row) => (
                    <div key={row.accountId} className="flex justify-between py-1.5">
                      <span>
                        {row.code} · {row.name}
                      </span>
                      <span className="font-medium">{formatMoney(row.balance, baseCurrency)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between py-1.5 text-slate-700">
                    <span>Current Period Net Income</span>
                    <span className="font-medium">
                      {formatMoney(balanceSheet.currentPeriodNetIncome, baseCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 font-semibold text-slate-900">
                    <span>Total Liabilities &amp; Equity</span>
                    <span>{formatMoney(balanceSheet.totalLiabilitiesAndEquity, baseCurrency)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cash Flow Statement */}
      {section === 'cash_flow' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Indirect Cash Flow Statement (Reconciled to Cash &amp; Bank Ledger)
            </h3>
            {cashFlow && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  cashFlow.reconcilesWithCashLedger
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {cashFlow.reconcilesWithCashLedger
                  ? 'Reconciles with Cash GL'
                  : 'Reconciliation Variance'}
              </span>
            )}
          </div>
          {cashFlow && (
            <div className="mt-4 max-w-2xl divide-y divide-slate-100 text-xs">
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Net Income (Operating Starting Point)</span>
                <span className="font-medium">
                  {formatMoney(cashFlow.operatingActivities.netIncome, baseCurrency)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Working Capital Adjustments (AR / Inventory / AP)</span>
                <span className="font-medium">
                  {formatMoney(cashFlow.operatingActivities.workingCapitalAdjustments, baseCurrency)}
                </span>
              </div>
              <div className="flex justify-between py-2 font-semibold text-slate-900">
                <span>Net Cash from Operating Activities</span>
                <span>
                  {formatMoney(cashFlow.operatingActivities.netCashFromOperating, baseCurrency)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Net Cash from Investing Activities</span>
                <span className="font-medium">
                  {formatMoney(cashFlow.investingActivities.netCashFromInvesting, baseCurrency)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Net Cash from Financing Activities</span>
                <span className="font-medium">
                  {formatMoney(cashFlow.financingActivities.netCashFromFinancing, baseCurrency)}
                </span>
              </div>
              <div className="flex justify-between py-2 text-slate-700">
                <span>Opening Cash Balance</span>
                <span>{formatMoney(cashFlow.openingCashBalance, baseCurrency)}</span>
              </div>
              <div className="flex justify-between py-2 text-sm font-bold text-slate-900">
                <span>Closing Cash Balance (Net Change: {formatMoney(cashFlow.netCashChange, baseCurrency)})</span>
                <span>{formatMoney(cashFlow.closingCashBalance, baseCurrency)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Trial Balance */}
      {section === 'trial_balance' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Trial Balance</h3>
            {trialBalance && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  trialBalance.isBalanced
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                Debits = Credits ({formatMoney(trialBalance.totalDebitBalance, baseCurrency)})
              </span>
            )}
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2 text-right">Period Debit</th>
                  <th className="px-3 py-2 text-right">Period Credit</th>
                  <th className="px-3 py-2 text-right">Debit Balance</th>
                  <th className="px-3 py-2 text-right">Credit Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(trialBalance?.rows ?? []).map((row) => (
                  <tr key={row.accountId}>
                    <td className="px-3 py-2 font-mono">{row.code}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{row.name}</td>
                    <td className="px-3 py-2 text-slate-500">{row.accountType}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(row.periodDebit, baseCurrency)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(row.periodCredit, baseCurrency)}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {row.debitBalance > 0 ? formatMoney(row.debitBalance, baseCurrency) : '-'}
                    </td>
                    <td className="px-3 py-2 text-right font-medium">
                      {row.creditBalance > 0 ? formatMoney(row.creditBalance, baseCurrency) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
              {trialBalance && (
                <tfoot className="bg-slate-50 font-semibold text-slate-900">
                  <tr>
                    <td colSpan={5} className="px-3 py-2 text-right">
                      Totals
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatMoney(trialBalance.totalDebitBalance, baseCurrency)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatMoney(trialBalance.totalCreditBalance, baseCurrency)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* AR & AP Aging */}
      {section === 'aging' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Accounts Receivable Aging ({aging?.receivables.count ?? 0} open docs)
            </h3>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {AGING_BUCKETS.map(([key, label]) => (
                <div key={key} className="flex justify-between py-2">
                  <span className="text-slate-600">{label}</span>
                  <span className="font-semibold text-slate-900">
                    {formatMoney(aging?.receivables.buckets[key] ?? 0, baseCurrency)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Accounts Payable Aging ({aging?.payables.count ?? 0} open bills)
            </h3>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {AGING_BUCKETS.map(([key, label]) => (
                <div key={key} className="flex justify-between py-2">
                  <span className="text-slate-600">{label}</span>
                  <span className="font-semibold text-slate-900">
                    {formatMoney(aging?.payables.buckets[key] ?? 0, baseCurrency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* General Ledger */}
      {section === 'general_ledger' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Immutable General Ledger ({visibleGlRows.length} entries)
            </h3>
            <div className="flex items-center gap-2">
              <select
                value={glAccountId}
                onChange={(e) => handleFilterGeneralLedger(e.target.value)}
                disabled={loadingGl}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
              >
                <option value="">All Postable GL Accounts</option>
                {accounts
                  .filter((a) => a.allowPosting)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Journal #</th>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2 text-right">Base Debit</th>
                  <th className="px-3 py-2 text-right">Base Credit</th>
                  <th className="px-3 py-2 text-right">Running Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleGlRows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-500">
                      {new Date(row.postingDate).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-800">{row.entryNumber}</td>
                    <td className="px-3 py-2 text-slate-800">
                      {row.account.code} · {row.account.name}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{row.sourceType}</td>
                    <td className="px-3 py-2 text-slate-600">{row.description ?? '-'}</td>
                    <td className="px-3 py-2 text-right font-medium text-slate-900">
                      {row.baseDebitAmount > 0 ? formatMoney(row.baseDebitAmount, baseCurrency) : '-'}
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-slate-900">
                      {row.baseCreditAmount > 0 ? formatMoney(row.baseCreditAmount, baseCurrency) : '-'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-700">
                      {formatMoney(row.runningBalance, baseCurrency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Financial Audit Trail */}
      {section === 'audit' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">
            Immutable Financial Audit Log ({auditLogs.length} events)
          </h3>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-800">
                    {log.action}
                  </span>
                  <span className="ml-2 text-slate-700">
                    {log.entityType} ({log.entityId.slice(0, 8)}…)
                  </span>
                  <span className="ml-2 text-slate-500">
                    by {log.actor?.displayName ?? 'System'}
                  </span>
                </div>
                <span className="text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
