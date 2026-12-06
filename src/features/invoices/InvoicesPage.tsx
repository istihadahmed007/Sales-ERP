import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CreditCard, Info, Plus, Receipt, Search } from 'lucide-react';
import { InvoiceStatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { INVOICE_STATUSES, type Invoice } from '../../types/erp';
import { formatDate, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { CreateInvoiceModal } from './CreateInvoiceModal';
import { InvoiceDetailDrawer } from './InvoiceDetailDrawer';
import { deriveInvoiceStatus } from './invoiceService';
import { RecordPaymentModal } from './RecordPaymentModal';
import { useErp } from '../store/useErp';

export function InvoicesPage() {
  const { db } = useErp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [quickPayInvoice, setQuickPayInvoice] = useState<Invoice | null>(null);
  const selectedInvoiceId = searchParams.get('invoiceId');

  const today = todayISO();

  const enrichedInvoices = useMemo(
    () =>
      db.invoices
        .map((inv) => ({
          invoice: inv,
          effectiveStatus: deriveInvoiceStatus(inv, today),
        }))
        .sort((a, b) => b.invoice.issueDate.localeCompare(a.invoice.issueDate)),
    [db.invoices, today],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedInvoices.filter(({ invoice, effectiveStatus }) => {
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) {
        return false;
      }
      if (q) {
        const cust = db.customers.find((c) => c.id === invoice.customerId);
        const custName = (
          cust?.companyName ||
          cust?.name ||
          ''
        ).toLowerCase();
        return (
          invoice.invoiceNumber.toLowerCase().includes(q) ||
          invoice.orderNumber.toLowerCase().includes(q) ||
          custName.includes(q)
        );
      }
      return true;
    });
  }, [db.customers, enrichedInvoices, query, statusFilter]);

  const totals = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let outstanding = 0;
    let overdue = 0;
    for (const { invoice, effectiveStatus } of enrichedInvoices) {
      if (effectiveStatus !== 'Draft') {
        billed += invoice.total;
        collected += invoice.amountPaid;
        outstanding += invoice.balanceDue;
        if (effectiveStatus === 'Overdue') {
          overdue += invoice.balanceDue;
        }
      }
    }
    return { billed, collected, outstanding, overdue };
  }, [enrichedInvoices]);

  const selectedInvoice = useMemo(
    () => db.invoices.find((i) => i.id === selectedInvoiceId) ?? null,
    [db.invoices, selectedInvoiceId],
  );

  const openDrawer = (id: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('invoiceId', id);
    setSearchParams(next, { replace: true });
  };

  const closeDrawer = () => {
    if (searchParams.has('invoiceId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('invoiceId');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoices & Payments"
        description="Generate invoices from sales orders, monitor overdue receivables, and record offline payments."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            Create Invoice from Order
          </button>
        }
      />

      {/* Receivables Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Issued</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {formatCurrency(totals.billed)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Collected</p>
          <p className="mt-1 text-xl font-semibold text-emerald-700 tabular-nums">
            {formatCurrency(totals.collected)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Outstanding Balance
          </p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {formatCurrency(totals.outstanding)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Overdue Balance</p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              totals.overdue > 0 ? 'text-rose-600' : 'text-navy-900'
            }`}
          >
            {formatCurrency(totals.overdue)}
          </p>
        </div>
      </div>

      {/* MVP Notice */}
      <div className="flex items-center gap-2 rounded-2xl border border-[#e8e7f5] bg-white px-4 py-2.5 text-xs text-slate-600">
        <Info className="h-4 w-4 shrink-0 text-lavender-700" />
        <span>
          Payment entries update invoice and order balances for accounting
          tracking only — live payment gateways are not connected in this MVP.
        </span>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search invoice #, order #, customer..."
              aria-label="Search invoices"
              className="w-full rounded-lg border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter invoices by status"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Invoice Statuses</option>
            {INVOICE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-5 w-5" />}
          title="No invoices found"
          description="Generate an invoice from an active sales order or clear filters."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Issue / Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(({ invoice, effectiveStatus }) => {
                  const cust = db.customers.find(
                    (c) => c.id === invoice.customerId,
                  );
                  const custName = cust
                    ? cust.companyName || cust.name
                    : 'Unknown Customer';
                  return (
                    <tr
                      key={invoice.id}
                      className={`hover:bg-lavender-50/40 ${
                        effectiveStatus === 'Overdue' ? 'bg-rose-50/30' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDrawer(invoice.id)}
                          className="font-mono text-xs font-semibold text-lavender-700 hover:underline"
                        >
                          {invoice.invoiceNumber}
                        </button>
                        <p className="font-mono text-[11px] text-slate-500">
                          Order {invoice.orderNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={`/customers/${invoice.customerId}`}
                          className="font-medium text-navy-900 hover:text-lavender-700"
                        >
                          {custName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                        <p>{formatDate(invoice.issueDate)}</p>
                        <p
                          className={
                            effectiveStatus === 'Overdue'
                              ? 'font-semibold text-rose-600'
                              : 'text-slate-400'
                          }
                        >
                          Due {formatDate(invoice.dueDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <InvoiceStatusBadge status={effectiveStatus} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(invoice.total)}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-700 tabular-nums">
                        {formatCurrency(invoice.amountPaid)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatCurrency(invoice.balanceDue)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {effectiveStatus !== 'Draft' &&
                            invoice.balanceDue > 0.005 && (
                              <button
                                type="button"
                                onClick={() => setQuickPayInvoice(invoice)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800"
                              >
                                <CreditCard className="h-3 w-3" />
                                Pay
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => openDrawer(invoice.id)}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            View
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CreateInvoiceModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(invId) => openDrawer(invId)}
      />

      <InvoiceDetailDrawer
        invoice={selectedInvoice}
        onClose={closeDrawer}
      />

      <RecordPaymentModal
        open={Boolean(quickPayInvoice)}
        onClose={() => setQuickPayInvoice(null)}
        invoice={quickPayInvoice}
      />
    </div>
  );
}
