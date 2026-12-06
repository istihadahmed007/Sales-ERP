import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Download } from 'lucide-react';
import {
  Badge,
  InvoiceStatusBadge,
  LeadStageBadge,
  QuoteStatusBadge,
} from '../../components/ui/Badge';
import { PageHeader } from '../../components/ui/PageHeader';
import { daysAgoISO, formatDate, todayISO } from '../../utils/date';
import {
  downloadCsv,
  formatCurrency,
  formatNumber,
  formatPercent,
} from '../../utils/format';
import { useErp } from '../store/useErp';
import {
  buildLeadConversionReport,
  buildOutstandingInvoicesReport,
  buildQuotesOutcomeReport,
  buildSalesByDateReport,
  buildSalesByProductReport,
  buildSalesByRepReport,
  type ReportFilter,
} from './reportCalculations';

type ReportTab =
  | 'sales_date'
  | 'sales_rep'
  | 'sales_product'
  | 'lead_stage'
  | 'quotes_outcome'
  | 'outstanding_invoices';

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'sales_date', label: 'Sales by Date' },
  { id: 'sales_rep', label: 'Sales by Rep' },
  { id: 'sales_product', label: 'Sales by Product' },
  { id: 'lead_stage', label: 'Lead Conversion' },
  { id: 'quotes_outcome', label: 'Quotes Won / Lost' },
  { id: 'outstanding_invoices', label: 'Outstanding Invoices' },
];

export function ReportsPage() {
  const { db, pushToast } = useErp();

  const today = todayISO();
  const [activeTab, setActiveTab] = useState<ReportTab>('sales_date');
  const [fromDate, setFromDate] = useState(daysAgoISO(89));
  const [toDate, setToDate] = useState(today);
  const [rep, setRep] = useState('ALL');

  const filter: ReportFilter = useMemo(
    () => ({ fromDate, toDate, rep }),
    [fromDate, toDate, rep],
  );

  const salesByDate = useMemo(
    () => buildSalesByDateReport(db.orders, filter),
    [db.orders, filter],
  );
  const salesByRep = useMemo(
    () => buildSalesByRepReport(db.orders, db.quotes, db.settings.reps, filter),
    [db.orders, db.quotes, db.settings.reps, filter],
  );
  const salesByProduct = useMemo(
    () => buildSalesByProductReport(db.orders, db.products, filter),
    [db.orders, db.products, filter],
  );
  const leadConversion = useMemo(
    () => buildLeadConversionReport(db.leads, filter),
    [db.leads, filter],
  );
  const quotesOutcome = useMemo(
    () => buildQuotesOutcomeReport(db.quotes, filter),
    [db.quotes, filter],
  );
  const outstandingInvoices = useMemo(
    () =>
      buildOutstandingInvoicesReport(
        db.invoices,
        db.customers,
        db.orders,
        filter,
        today,
      ),
    [db.customers, db.invoices, db.orders, filter, today],
  );

  const applyPreset = (daysBack: number | 'ytd' | 'all') => {
    setToDate(today);
    if (daysBack === 'ytd') {
      setFromDate(`${new Date().getFullYear()}-01-01`);
    } else if (daysBack === 'all') {
      setFromDate('');
      setToDate('');
    } else {
      setFromDate(daysAgoISO(daysBack));
    }
  };

  const handleExportCsv = () => {
    switch (activeTab) {
      case 'sales_date':
        downloadCsv(
          `sales-by-date-${today}.csv`,
          ['Date', 'Orders', 'Revenue', 'Average Order Value'],
          salesByDate.map((r) => [
            r.date,
            r.orderCount,
            r.revenue.toFixed(2),
            r.averageOrderValue.toFixed(2),
          ]),
        );
        break;
      case 'sales_rep':
        downloadCsv(
          `sales-by-rep-${today}.csv`,
          [
            'Representative',
            'Orders',
            'Revenue',
            'Avg Order Value',
            'Quotes Issued',
            'Quotes Accepted',
            'Quote Win Rate (%)',
          ],
          salesByRep.map((r) => [
            r.rep,
            r.orderCount,
            r.revenue.toFixed(2),
            r.averageOrderValue.toFixed(2),
            r.quotesCount,
            r.acceptedQuotesCount,
            r.quoteWinRate.toFixed(1),
          ]),
        );
        break;
      case 'sales_product':
        downloadCsv(
          `sales-by-product-${today}.csv`,
          [
            'SKU',
            'Product Name',
            'Category',
            'Units Sold',
            'Revenue',
            'Estimated Cost',
            'Gross Profit',
            'Margin (%)',
          ],
          salesByProduct.map((r) => [
            r.sku,
            r.productName,
            r.category,
            r.unitsSold,
            r.revenue.toFixed(2),
            r.estimatedCost.toFixed(2),
            r.grossProfit.toFixed(2),
            r.marginPercent.toFixed(1),
          ]),
        );
        break;
      case 'lead_stage':
        downloadCsv(
          `lead-conversion-${today}.csv`,
          ['Stage', 'Lead Count', 'Share (%)', 'Total Value', 'Avg Deal Value'],
          leadConversion.rows.map((r) => [
            r.stage,
            r.leadCount,
            r.sharePercent.toFixed(1),
            r.totalValue.toFixed(2),
            r.averageValue.toFixed(2),
          ]),
        );
        break;
      case 'quotes_outcome':
        downloadCsv(
          `quotes-won-lost-${today}.csv`,
          ['Status', 'Quote Count', 'Share (%)', 'Total Value'],
          quotesOutcome.rows.map((r) => [
            r.status,
            r.count,
            r.sharePercent.toFixed(1),
            r.totalValue.toFixed(2),
          ]),
        );
        break;
      case 'outstanding_invoices':
        downloadCsv(
          `outstanding-invoices-${today}.csv`,
          [
            'Invoice #',
            'Order #',
            'Customer',
            'Issue Date',
            'Due Date',
            'Status',
            'Total',
            'Paid',
            'Balance Due',
            'Days Overdue',
            'Aging Bucket',
          ],
          outstandingInvoices.map((r) => [
            r.invoiceNumber,
            r.orderNumber,
            r.customerName,
            r.issueDate,
            r.dueDate,
            r.status,
            r.total.toFixed(2),
            r.amountPaid.toFixed(2),
            r.balanceDue.toFixed(2),
            r.daysOverdue,
            r.agingBucket,
          ]),
        );
        break;
    }
    pushToast({
      type: 'success',
      title: 'CSV exported',
      description: 'Report downloaded to your device.',
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Analytics"
        description="Operational sales, pipeline conversion, margin, and receivables aging reports."
        actions={
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs hover:bg-[#fafafe]"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        }
      />

      {/* Global Filters */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                className="mb-1 block text-xs font-medium text-slate-600"
                htmlFor="rep-from"
              >
                From Date
              </label>
              <input
                id="rep-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-1.5 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-medium text-slate-600"
                htmlFor="rep-to"
              >
                To Date
              </label>
              <input
                id="rep-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-1.5 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-medium text-slate-600"
                htmlFor="rep-owner"
              >
                Sales Representative
              </label>
              <select
                id="rep-owner"
                value={rep}
                onChange={(e) => setRep(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-1.5 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                <option value="ALL">All Representatives</option>
                {db.settings.reps.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset(29)}
              className="rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              30D
            </button>
            <button
              type="button"
              onClick={() => applyPreset(89)}
              className="rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              90D
            </button>
            <button
              type="button"
              onClick={() => applyPreset('ytd')}
              className="rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              YTD
            </button>
            <button
              type="button"
              onClick={() => applyPreset('all')}
              className="rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              All Time
            </button>
          </div>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap gap-2">
        {REPORT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === t.id
                ? 'bg-lavender-600 text-white shadow-2xs'
                : 'border border-[#e8e7f5] bg-white text-slate-700 hover:bg-[#fafafe]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* Report Content */}
      <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
        {activeTab === 'sales_date' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8e7f5] bg-[#fafafe] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">
                  Sales by Date
                </h2>
                <p className="text-xs text-slate-500">
                  Excludes cancelled orders
                </p>
              </div>
              <div className="flex gap-6 text-xs tabular-nums">
                <span>
                  Orders:{' '}
                  <strong className="text-navy-900">
                    {formatNumber(
                      salesByDate.reduce((s, r) => s + r.orderCount, 0),
                    )}
                  </strong>
                </span>
                <span>
                  Revenue:{' '}
                  <strong className="text-navy-900">
                    {formatCurrency(
                      salesByDate.reduce((s, r) => s + r.revenue, 0),
                    )}
                  </strong>
                </span>
              </div>
            </div>

            {salesByDate.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No sales orders in selected date range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Order Date</th>
                      <th className="px-4 py-3 text-right">Orders</th>
                      <th className="px-4 py-3 text-right">Avg Order Value</th>
                      <th className="px-4 py-3 text-right">Total Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesByDate.map((row) => (
                      <tr key={row.date}>
                        <td className="px-4 py-3 font-medium text-navy-900 tabular-nums">
                          {formatDate(row.date)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {row.orderCount}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                          {formatCurrency(row.averageOrderValue)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                          {formatCurrency(row.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'sales_rep' && (
          <div>
            <div className="border-b border-[#e8e7f5] bg-[#fafafe] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-navy-900">
                Sales by Representative
              </h2>
              <p className="text-xs text-slate-500">
                Revenue, order volume, and quote win rate per rep
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Representative</th>
                    <th className="px-4 py-3 text-right">Orders</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">Avg Order</th>
                    <th className="px-4 py-3 text-right">Quotes</th>
                    <th className="px-4 py-3 text-right">Quote Win Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesByRep.map((row) => (
                    <tr key={row.rep}>
                      <td className="px-4 py-3 font-medium text-navy-900">
                        {row.rep}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.orderCount}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatCurrency(row.revenue)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                        {formatCurrency(row.averageOrderValue)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                        {row.acceptedQuotesCount} / {row.quotesCount}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                        {formatPercent(row.quoteWinRate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'sales_product' && (
          <div>
            <div className="border-b border-[#e8e7f5] bg-[#fafafe] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-navy-900">
                Sales by Product
              </h2>
              <p className="text-xs text-slate-500">
                Units sold, revenue, landed cost, and gross margin
              </p>
            </div>
            {salesByProduct.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No product sales recorded in selected range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">SKU &amp; Product</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Units Sold</th>
                      <th className="px-4 py-3 text-right">Revenue</th>
                      <th className="px-4 py-3 text-right">Est. Cost</th>
                      <th className="px-4 py-3 text-right">Gross Profit</th>
                      <th className="px-4 py-3 text-right">Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesByProduct.map((row) => (
                      <tr key={row.productId}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-navy-900">
                            {row.productName}
                          </p>
                          <p className="font-mono text-xs text-slate-500">
                            {row.sku}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {row.category}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatNumber(row.unitsSold)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                          {formatCurrency(row.revenue)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                          {formatCurrency(row.estimatedCost)}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-emerald-700 tabular-nums">
                          {formatCurrency(row.grossProfit)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPercent(row.marginPercent)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'lead_stage' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8e7f5] bg-[#fafafe] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">
                  Lead Conversion by Stage
                </h2>
                <p className="text-xs text-slate-500">
                  Active leads created in selected range
                </p>
              </div>
              <div className="flex gap-6 text-xs tabular-nums">
                <span>
                  Total Leads:{' '}
                  <strong className="text-navy-900">
                    {leadConversion.totalLeads}
                  </strong>
                </span>
                <span>
                  Closed Win Rate:{' '}
                  <strong className="text-emerald-700">
                    {formatPercent(leadConversion.winRate)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Pipeline Stage</th>
                    <th className="px-4 py-3 text-right">Lead Count</th>
                    <th className="px-4 py-3 text-right">Share</th>
                    <th className="px-4 py-3 text-right">Total Value</th>
                    <th className="px-4 py-3 text-right">Avg Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leadConversion.rows.map((row) => (
                    <tr key={row.stage}>
                      <td className="px-4 py-3">
                        <LeadStageBadge stage={row.stage} />
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {row.leadCount}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                        {formatPercent(row.sharePercent)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatCurrency(row.totalValue)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                        {formatCurrency(row.averageValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'quotes_outcome' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8e7f5] bg-[#fafafe] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">
                  Quotes Won / Lost Breakdown
                </h2>
                <p className="text-xs text-slate-500">
                  Quote pipeline disposition across issued proposals
                </p>
              </div>
              <div className="flex gap-6 text-xs tabular-nums">
                <span>
                  Total Quotes:{' '}
                  <strong className="text-navy-900">
                    {quotesOutcome.totalQuotes}
                  </strong>
                </span>
                <span>
                  Acceptance Rate:{' '}
                  <strong className="text-emerald-700">
                    {formatPercent(quotesOutcome.acceptanceRate)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Quote Status</th>
                    <th className="px-4 py-3 text-right">Count</th>
                    <th className="px-4 py-3 text-right">Share</th>
                    <th className="px-4 py-3 text-right">Total Quoted Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quotesOutcome.rows.map((row) => (
                    <tr key={row.status}>
                      <td className="px-4 py-3">
                        <QuoteStatusBadge status={row.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {row.count}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                        {formatPercent(row.sharePercent)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatCurrency(row.totalValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'outstanding_invoices' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8e7f5] bg-[#fafafe] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">
                  Outstanding Invoices &amp; Aging
                </h2>
                <p className="text-xs text-slate-500">
                  Issued invoices with open balances
                </p>
              </div>
              <span className="text-xs tabular-nums">
                Total Outstanding:{' '}
                <strong className="text-navy-900">
                  {formatCurrency(
                    outstandingInvoices.reduce((s, r) => s + r.balanceDue, 0),
                  )}
                </strong>
              </span>
            </div>
            {outstandingInvoices.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No outstanding invoices in this filter range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Invoice #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Aging</th>
                      <th className="px-4 py-3 text-right">Balance Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {outstandingInvoices.map((row) => (
                      <tr key={row.invoiceId}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold">
                          <Link
                            to={`/invoices?invoiceId=${row.invoiceId}`}
                            className="text-lavender-700 hover:underline"
                          >
                            {row.invoiceNumber}
                          </Link>
                        </td>
                        <td className="px-4 py-3 font-medium text-navy-900">
                          {row.customerName}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                          {formatDate(row.dueDate)}
                        </td>
                        <td className="px-4 py-3">
                          <InvoiceStatusBadge
                            status={
                              row.status as
                                | 'Draft'
                                | 'Unpaid'
                                | 'Partially Paid'
                                | 'Paid'
                                | 'Overdue'
                            }
                          />
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              row.agingBucket === 'Current'
                                ? 'slate'
                                : row.agingBucket === '1-30 Days'
                                  ? 'amber'
                                  : 'rose'
                            }
                          >
                            {row.agingBucket}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                          {formatCurrency(row.balanceDue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
