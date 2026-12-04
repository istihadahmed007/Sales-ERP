'use client';

import { useState } from 'react';
import { Award, BarChart3, DollarSign, Percent, Target, TrendingUp } from 'lucide-react';
import { apiRequest, BranchRecord, TenantMemberRecord } from '@/lib/crm-client';
import { BankAccountRecord, formatMoney, todayDateInput } from '@/lib/accounting-client';
import {
  SalesCommissionRecord,
  SalesCommissionRuleRecord,
  SalesInvoiceRecord,
  SalesOrderRecord,
  SalesSummaryReport,
  SalesTargetRecord,
} from '@/lib/sales-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  currency: string;
  branches: BranchRecord[];
  members: TenantMemberRecord[];
  bankAccounts: BankAccountRecord[];
  orders: SalesOrderRecord[];
  invoices: SalesInvoiceRecord[];
  targets: SalesTargetRecord[];
  commissionRules: SalesCommissionRuleRecord[];
  commissions: SalesCommissionRecord[];
  summary: SalesSummaryReport | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function SalesReportsTab({
  accessToken,
  tenantId,
  companyId,
  currency,
  branches,
  members,
  bankAccounts,
  orders,
  invoices,
  targets,
  commissionRules,
  commissions,
  summary,
  onRefresh,
  onNotify,
}: Props) {
  const [busy, setBusy] = useState(false);

  // Date filter for ad-hoc live summary query
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filteredSummary, setFilteredSummary] = useState<SalesSummaryReport | null>(null);

  // Target Form
  const [targetName, setTargetName] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [targetBranchId, setTargetBranchId] = useState('');
  const [periodStart, setPeriodStart] = useState(todayDateInput);
  const [periodEnd, setPeriodEnd] = useState(todayDateInput);
  const [targetAmount, setTargetAmount] = useState('25000');

  // Commission Rule Form
  const [ruleCode, setRuleCode] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [ruleRate, setRuleRate] = useState('5');
  const [ruleTrigger, setRuleTrigger] = useState<'ON_INVOICE' | 'ON_PAYMENT' | 'ON_ORDER'>('ON_INVOICE');
  const [minAttainment, setMinAttainment] = useState('');

  // Calculate Commission Form
  const [calcUserId, setCalcUserId] = useState(members[0]?.userId ?? '');
  const [calcInvoiceId, setCalcInvoiceId] = useState('');
  const [calcOrderId, setCalcOrderId] = useState('');
  const [calcRateOverride, setCalcRateOverride] = useState('');
  const [calcBankAccountId, setCalcBankAccountId] = useState('');

  const report = filteredSummary ?? summary;
  const kpis = report?.kpis;

  async function runFilteredReport() {
    if (!companyId) return;
    setBusy(true);
    try {
      const qs = new URLSearchParams({ companyId });
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);
      const data = await apiRequest<SalesSummaryReport>(
        accessToken,
        `/tenants/${tenantId}/sales/reports/summary?${qs.toString()}`,
      );
      setFilteredSummary(data);
      onNotify('Sales report recalculated from live transactions.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load sales report', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTarget(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    setBusy(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/sales/targets`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          branchId: targetBranchId || undefined,
          userId: targetUserId || undefined,
          name: targetName,
          periodStart,
          periodEnd,
          targetAmount: Number(targetAmount),
          currency,
        }),
      });
      setTargetName('');
      onNotify('Sales target created and attainment computed.');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create target', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCommissionRule(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    setBusy(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/sales/commission-rules`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          code: ruleCode,
          name: ruleName,
          ratePercent: Number(ruleRate),
          triggerOn: ruleTrigger,
          minTargetAttainmentPercent: minAttainment ? Number(minAttainment) : undefined,
        }),
      });
      setRuleCode('');
      setRuleName('');
      onNotify('Sales commission rule created.');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create commission rule', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCalculateCommission(e: React.FormEvent) {
    e.preventDefault();
    const effectiveUserId = calcUserId || members[0]?.userId || '';
    if (!companyId || !effectiveUserId) {
      onNotify('Select a salesperson first.', 'err');
      return;
    }
    setBusy(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/sales/commissions/calculate`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          salespersonUserId: effectiveUserId,
          salesInvoiceId: calcInvoiceId || undefined,
          salesOrderId: !calcInvoiceId && calcOrderId ? calcOrderId : undefined,
          ratePercent: calcRateOverride ? Number(calcRateOverride) : undefined,
          bankAccountId: calcBankAccountId || undefined,
        }),
      });
      onNotify('Commission calculated and synced to GL.');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to calculate commission', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Transactional Report Filter */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BarChart3 className="h-4 w-4 text-teal-700" />
            <span>Live Transactional Sales Performance &amp; Margin Report</span>
          </h3>
          <p className="text-xs text-slate-500">
            All totals computed directly from Sales Orders, Invoices, COGS, Credit Notes, Receipts &amp; Commissions.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="block">
            <span className="text-[11px] text-slate-500">From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-0.5 block rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-500">To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-0.5 block rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={runFilteredReport}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Apply Period
          </button>
          {filteredSummary && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setFilteredSummary(null);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Net Sales Revenue</span>
            <DollarSign className="h-4 w-4 text-teal-700" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900">
            {formatMoney(kpis?.netSalesRevenue ?? 0, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Gross {formatMoney(kpis?.grossInvoiced ?? 0, currency)} · Credits{' '}
            {formatMoney(kpis?.totalCreditNotes ?? 0, currency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Gross Margin</span>
            <TrendingUp className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-emerald-800">
            {formatMoney(kpis?.grossMarginAmount ?? 0, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Margin {(kpis?.grossMarginPercent ?? 0).toFixed(2)}% · COGS{' '}
            {formatMoney(kpis?.cogsTotal ?? 0, currency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Collections &amp; Open AR</span>
            <Percent className="h-4 w-4 text-indigo-700" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900">
            {formatMoney(kpis?.totalPaymentsCollected ?? 0, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Open AR {formatMoney(kpis?.outstandingReceivables ?? 0, currency)} · Refunds{' '}
            {formatMoney(kpis?.totalRefunds ?? 0, currency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Funnel &amp; Attainment</span>
            <Target className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900">
            {(kpis?.quotationConversionRatePercent ?? 0).toFixed(1)}% Win ·{' '}
            {(kpis?.targetAttainmentPercent ?? 0).toFixed(1)}% Goal
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Orders {kpis?.ordersCount ?? 0} (Cancel {(kpis?.orderCancellationRatePercent ?? 0).toFixed(1)}%) ·
            Delivered {kpis?.deliveredCount ?? 0}/{kpis?.deliveriesCount ?? 0}
          </p>
        </div>
      </div>

      {/* Targets & Commission Setup Row */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Sales Targets */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Target className="h-4 w-4 text-teal-700" />
            <span>Sales Targets &amp; Live Attainment ({targets.length})</span>
          </h4>
          <form onSubmit={handleCreateTarget} className="mt-3 grid gap-2.5 sm:grid-cols-2 text-xs">
            <input
              required
              placeholder="Target title (e.g. Q4 Enterprise Quota)"
              value={targetName}
              onChange={(e) => setTargetName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 sm:col-span-2"
            />
            <select
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">All Salespeople (Company/Branch)</option>
              {members.map((m) => (
                <option key={m.id} value={m.userId}>
                  {m.user.displayName} ({m.user.email})
                </option>
              ))}
            </select>
            <select
              value={targetBranchId}
              onChange={(e) => setTargetBranchId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
            <input
              required
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <input
              required
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <input
              required
              type="number"
              min="1"
              step="0.01"
              placeholder="Target amount"
              value={targetAmount}
              onChange={(e) => setTargetAmount(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Create Sales Target
            </button>
          </form>

          <div className="mt-4 space-y-2.5">
            {targets.length === 0 ? (
              <p className="text-xs text-slate-500">No sales targets configured for this scope.</p>
            ) : (
              targets.map((t) => {
                const pct = Math.min(100, Math.max(0, t.attainmentPercent));
                return (
                  <div key={t.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{t.name}</p>
                        <p className="text-slate-500">
                          {t.user ? t.user.displayName : 'Team Wide'} ·{' '}
                          {t.branch ? t.branch.name : 'All Branches'} · {t.periodStart.slice(0, 10)} →{' '}
                          {t.periodEnd.slice(0, 10)}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-teal-800">
                        {t.attainmentPercent.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full bg-teal-600" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex justify-between font-mono text-[11px] text-slate-600">
                      <span>Achieved: {formatMoney(t.achievedAmount, t.currency)}</span>
                      <span>Goal: {formatMoney(t.targetAmount, t.currency)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Commission Rules & Calculation */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Award className="h-4 w-4 text-amber-600" />
            <span>Commission Rules ({commissionRules.length}) &amp; Accruals ({commissions.length})</span>
          </h4>
          <form onSubmit={handleCreateCommissionRule} className="mt-3 grid gap-2 sm:grid-cols-3 text-xs">
            <input
              required
              placeholder="Rule code (e.g. STD-5)"
              value={ruleCode}
              onChange={(e) => setRuleCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
            />
            <input
              required
              placeholder="Rule name"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 sm:col-span-2"
            />
            <input
              required
              type="number"
              min="0.01"
              max="100"
              step="0.01"
              placeholder="Rate %"
              value={ruleRate}
              onChange={(e) => setRuleRate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
            <select
              value={ruleTrigger}
              onChange={(e) =>
                setRuleTrigger(e.target.value as 'ON_INVOICE' | 'ON_PAYMENT' | 'ON_ORDER')
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="ON_INVOICE">Trigger: On Invoice</option>
              <option value="ON_PAYMENT">Trigger: On Payment</option>
              <option value="ON_ORDER">Trigger: On Order</option>
            </select>
            <input
              type="number"
              min="0"
              max="500"
              step="1"
              placeholder="Min target % (opt)"
              value={minAttainment}
              onChange={(e) => setMinAttainment(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 sm:col-span-3 disabled:opacity-50"
            >
              Add Commission Rule
            </button>
          </form>

          <form
            onSubmit={handleCalculateCommission}
            className="mt-4 grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-2 text-xs"
          >
            <select
              value={calcUserId || members[0]?.userId || ''}
              onChange={(e) => setCalcUserId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              {members.map((m) => (
                <option key={m.id} value={m.userId}>
                  Rep: {m.user.displayName}
                </option>
              ))}
            </select>
            <select
              value={calcInvoiceId}
              onChange={(e) => setCalcInvoiceId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Select Invoice (optional)...</option>
              {invoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} ({formatMoney(inv.totalAmount, inv.currency)})
                </option>
              ))}
            </select>
            <select
              value={calcOrderId}
              onChange={(e) => setCalcOrderId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Or Sales Order...</option>
              {orders.map((ord) => (
                <option key={ord.id} value={ord.id}>
                  {ord.orderNumber} ({formatMoney(ord.totalAmount, ord.currency)})
                </option>
              ))}
            </select>
            <select
              value={calcBankAccountId}
              onChange={(e) => setCalcBankAccountId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Accrue to Payable (2200)</option>
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  Pay Now via {b.code} · {b.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0.01"
              max="100"
              step="0.01"
              placeholder="Override rate % (optional)"
              value={calcRateOverride}
              onChange={(e) => setCalcRateOverride(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Calculate &amp; Post Commission
            </button>
          </form>

          <div className="mt-4 max-h-56 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Commission #</th>
                  <th className="px-3 py-2">Salesperson</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {commissions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                      No commissions recorded yet.
                    </td>
                  </tr>
                ) : (
                  commissions.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-mono">{c.commissionNumber}</td>
                      <td className="px-3 py-2">{c.salesperson?.displayName ?? 'Rep'}</td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {c.salesInvoice?.invoiceNumber ?? c.salesOrder?.orderNumber ?? 'Manual'} (
                        {Number(c.commissionRatePercent)}%)
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {formatMoney(c.commissionAmount, c.currency)}
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {c.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Leaderboards & Monthly Trend */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Top Products by Revenue</h4>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-1.5">Product</th>
                  <th className="py-1.5 text-right">Qty</th>
                  <th className="py-1.5 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.topProducts ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-4 text-center text-slate-500">
                      No invoiced items yet.
                    </td>
                  </tr>
                ) : (
                  report!.topProducts.map((p) => (
                    <tr key={p.productId}>
                      <td className="py-2">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{p.sku}</div>
                      </td>
                      <td className="py-2 text-right font-mono">{p.quantitySold.toFixed(1)}</td>
                      <td className="py-2 text-right font-mono font-semibold">
                        {formatMoney(p.revenue, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Salesperson Leaderboard</h4>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-1.5">Rep</th>
                  <th className="py-1.5 text-right">Invoiced</th>
                  <th className="py-1.5 text-right">Comm.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.salespersonPerformance ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-4 text-center text-slate-500">
                      No salesperson activity yet.
                    </td>
                  </tr>
                ) : (
                  report!.salespersonPerformance.map((sp) => (
                    <tr key={sp.userId}>
                      <td className="py-2">
                        <div className="font-medium text-slate-900">{sp.displayName}</div>
                        <div className="text-[11px] text-slate-500">{sp.orderCount} orders</div>
                      </td>
                      <td className="py-2 text-right font-mono">
                        {formatMoney(sp.invoicedRevenue, currency)}
                      </td>
                      <td className="py-2 text-right font-mono text-amber-700">
                        {formatMoney(sp.commissionEarned, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Monthly Invoiced vs Collected</h4>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-1.5">Month</th>
                  <th className="py-1.5 text-right">Invoiced</th>
                  <th className="py-1.5 text-right">Collected</th>
                  <th className="py-1.5 text-right">Credits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.monthlyTrend ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">
                      No monthly activity yet.
                    </td>
                  </tr>
                ) : (
                  report!.monthlyTrend.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2 font-mono">{m.month}</td>
                      <td className="py-2 text-right font-mono">{formatMoney(m.invoiced, currency)}</td>
                      <td className="py-2 text-right font-mono text-emerald-700">
                        {formatMoney(m.collected, currency)}
                      </td>
                      <td className="py-2 text-right font-mono text-rose-700">
                        {formatMoney(m.credits, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
