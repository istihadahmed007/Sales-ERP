'use client';

import { useMemo, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import {
  InvoiceStatusBadge,
  LeadStageBadge,
  QuoteStatusBadge,
} from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { useErp } from '@/features/store/useErp';
import { formatDate, todayISO } from '@/utils/date';
import {
  buildCsvContent,
  downloadCsvFile,
  formatCurrency,
  formatNumber,
  formatPercent,
} from '@/utils/format';
import {
  buildLeadConversionReport,
  buildOutstandingInvoicesReport,
  buildQuotesOutcomeReport,
  buildSalesByProductReport,
  type ReportFilter,
} from './reportCalculations';

type ReportTab = 'sales' | 'leads' | 'quotes' | 'aging';

export function ReportsPage() {
  const { db, currency, timezone } = useErp();

  const [tab, setTab] = useState<ReportTab>('sales');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rep, setRep] = useState('ALL');

  const refToday = todayISO(undefined, timezone);

  const filter: ReportFilter = useMemo(
    () => ({ fromDate, toDate, rep }),
    [fromDate, toDate, rep],
  );

  const salesRows = useMemo(
    () => buildSalesByProductReport(db.orders, db.products, filter),
    [db.orders, db.products, filter],
  );

  const leadReport = useMemo(
    () => buildLeadConversionReport(db.leads, filter),
    [db.leads, filter],
  );

  const quoteReport = useMemo(
    () => buildQuotesOutcomeReport(db.quotes, filter),
    [db.quotes, filter],
  );

  const agingRows = useMemo(
    () =>
      buildOutstandingInvoicesReport(
        db.invoices,
        db.customers,
        db.orders,
        filter,
        refToday,
      ),
    [db.invoices, db.customers, db.orders, filter, refToday],
  );

  const exportCsv = () => {
    if (tab === 'sales') {
      const csv = buildCsvContent(
        [
          'SKU',
          'Product',
          'Category',
          'Units Sold',
          'Revenue',
          'Est Cost',
          'Gross Profit',
          'Margin %',
        ],
        salesRows.map((r) => [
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
      downloadCsvFile(`sales-by-product-${refToday}.csv`, csv);
      return;
    }

    if (tab === 'leads') {
      const csv = buildCsvContent(
        ['Stage', 'Leads', 'Share %', 'Total Value', 'Avg Deal Value'],
        leadReport.rows.map((r) => [
          r.stage,
          r.leadCount,
          r.sharePercent.toFixed(1),
          r.totalValue.toFixed(2),
          r.averageValue.toFixed(2),
        ]),
      );
      downloadCsvFile(`lead-conversion-${refToday}.csv`, csv);
      return;
    }

    if (tab === 'quotes') {
      const csv = buildCsvContent(
        ['Status', 'Quote Count', 'Share %', 'Total Value'],
        quoteReport.rows.map((r) => [
          r.status,
          r.count,
          r.sharePercent.toFixed(1),
          r.totalValue.toFixed(2),
        ]),
      );
      downloadCsvFile(`quotes-outcome-${refToday}.csv`, csv);
      return;
    }

    const csv = buildCsvContent(
      [
        'Invoice #',
        'Order #',
        'Customer',
        'Issue Date',
        'Due Date',
        'Days Overdue',
        'Aging Bucket',
        'Total',
        'Paid',
        'Balance Due',
      ],
      agingRows.map((r) => [
        r.invoiceNumber,
        r.orderNumber,
        r.customerName,
        r.issueDate,
        r.dueDate,
        r.daysOverdue,
        r.agingBucket,
        r.total.toFixed(2),
        r.amountPaid.toFixed(2),
        r.balanceDue.toFixed(2),
      ]),
    );
    downloadCsvFile(`receivables-aging-${refToday}.csv`, csv);
  };

  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        description="Real-time product performance, pipeline conversion, quote acceptance, and receivables aging computed from PostgreSQL records."
        actions={
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-sm font-medium text-navy-900 hover:bg-lavender-50"
          >
            <Download className="h-4 w-4 text-lavender-600" />
            Export Current CSV
          </button>
        }
      />

      {/* Filter Bar */}
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border border-[#e6e5f5] bg-white p-3.5 sm:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#52536b]">
            From Date
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full rounded-xl border border-[#dfdef0] px-3 py-1.5 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#52536b]">
            To Date
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full rounded-xl border border-[#dfdef0] px-3 py-1.5 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#52536b]">
            Owner / Rep
          </label>
          <select
            value={rep}
            onChange={(e) => setRep(e.target.value)}
            className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          >
            <option value="ALL">All Team Members</option>
            {db.settings.reps.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
              setRep('ALL');
            }}
            className="w-full rounded-xl border border-[#dfdef0] px-3 py-1.5 text-sm font-medium text-[#52536b] hover:bg-lavender-50"
          >
            Reset Filters
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-4 flex flex-wrap gap-2 border-b border-[#ececf7]">
        {[
          { key: 'sales', label: 'Sales by Product' },
          { key: 'leads', label: 'Lead Conversion' },
          { key: 'quotes', label: 'Quotes Outcome' },
          { key: 'aging', label: 'Outstanding Invoices Aging' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as ReportTab)}
            className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === t.key
                ? 'border-lavender-600 text-lavender-700'
                : 'border-transparent text-[#64657e] hover:text-navy-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'sales' &&
        (salesRows.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="h-6 w-6" />}
            title="No product sales in selected range"
            description="Create and confirm sales orders to populate product revenue and gross margin reporting."
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                  <tr>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Units Sold</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">Est. Cost</th>
                    <th className="px-4 py-3 text-right">Gross Profit</th>
                    <th className="px-4 py-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ececf7]">
                  {salesRows.map((row) => (
                    <tr key={row.productId} className="bg-white">
                      <td className="px-4 py-3 font-mono text-xs text-[#64657e]">
                        {row.sku}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-navy-900">
                          {row.productName}
                        </p>
                        <p className="text-xs text-[#8a8ba6]">{row.category}</p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatNumber(row.unitsSold)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy-900">
                        {formatCurrency(row.revenue, currency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#64657e]">
                        {formatCurrency(row.estimatedCost, currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700">
                        {formatCurrency(row.grossProfit, currency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-navy-900">
                        {formatPercent(row.marginPercent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}

      {tab === 'leads' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="rounded-xl border border-[#e6e5f5] bg-white px-4 py-3 text-sm">
              <span className="text-[#64657e]">Total Leads in Period: </span>
              <strong className="text-navy-900">
                {leadReport.totalLeads}
              </strong>
            </div>
            <div className="rounded-xl border border-[#e6e5f5] bg-white px-4 py-3 text-sm">
              <span className="text-[#64657e]">Closed Win Rate: </span>
              <strong className="text-emerald-700">
                {formatPercent(leadReport.winRate)}
              </strong>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[#e6e5f5] bg-white">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Leads</th>
                  <th className="px-4 py-3 text-right">Share</th>
                  <th className="px-4 py-3 text-right">Total Value</th>
                  <th className="px-4 py-3 text-right">Average Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {leadReport.rows.map((row) => (
                  <tr key={row.stage} className="bg-white">
                    <td className="px-4 py-3">
                      <LeadStageBadge stage={row.stage} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium">
                      {row.leadCount}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#64657e]">
                      {formatPercent(row.sharePercent)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy-900">
                      {formatCurrency(row.totalValue, currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#52536b]">
                      {formatCurrency(row.averageValue, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'quotes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="rounded-xl border border-[#e6e5f5] bg-white px-4 py-3 text-sm">
              <span className="text-[#64657e]">Quotes Evaluated: </span>
              <strong className="text-navy-900">
                {quoteReport.totalQuotes}
              </strong>
            </div>
            <div className="rounded-xl border border-[#e6e5f5] bg-white px-4 py-3 text-sm">
              <span className="text-[#64657e]">Acceptance Rate: </span>
              <strong className="text-emerald-700">
                {formatPercent(quoteReport.acceptanceRate)}
              </strong>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[#e6e5f5] bg-white">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-4 py-3">Quote Status</th>
                  <th className="px-4 py-3 text-right">Count</th>
                  <th className="px-4 py-3 text-right">Share</th>
                  <th className="px-4 py-3 text-right">Total Quoted Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {quoteReport.rows.map((row) => (
                  <tr key={row.status} className="bg-white">
                    <td className="px-4 py-3">
                      <QuoteStatusBadge status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium">
                      {row.count}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#64657e]">
                      {formatPercent(row.sharePercent)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy-900">
                      {formatCurrency(row.totalValue, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'aging' &&
        (agingRows.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="h-6 w-6" />}
            title="No outstanding receivables"
            description="All issued invoices are settled or no invoices fall in the current filter."
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                  <tr>
                    <th className="px-4 py-3">Invoice #</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Due Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Days Overdue</th>
                    <th className="px-4 py-3">Aging Bucket</th>
                    <th className="px-4 py-3 text-right">Balance Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ececf7]">
                  {agingRows.map((row) => (
                    <tr key={row.invoiceId} className="bg-white">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-navy-900">
                          {row.invoiceNumber}
                        </p>
                        <p className="text-xs text-[#8a8ba6]">
                          {row.orderNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-medium text-navy-900">
                        {row.customerName}
                      </td>
                      <td className="px-4 py-3 text-[#52536b]">
                        {formatDate(row.dueDate)}
                      </td>
                      <td className="px-4 py-3">
                        <InvoiceStatusBadge
                          status={
                            row.status as
                              | 'Unpaid'
                              | 'Partially Paid'
                              | 'Overdue'
                          }
                        />
                      </td>
                      <td
                        className={`px-4 py-3 text-right tabular-nums font-medium ${
                          row.daysOverdue > 0
                            ? 'text-rose-700'
                            : 'text-[#64657e]'
                        }`}
                      >
                        {row.daysOverdue}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-navy-900">
                        {row.agingBucket}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy-900">
                        {formatCurrency(row.balanceDue, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
    </div>
  );
}
