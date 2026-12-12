'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  INVOICE_STATUSES,
  type Invoice,
  type InvoiceStatus,
} from '@salesflow/shared-types';
import { Plus, Receipt, Search } from 'lucide-react';
import { InvoiceStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { useErp } from '@/features/store/useErp';
import { formatDate, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { CreateInvoiceModal } from './CreateInvoiceModal';
import { InvoiceDetailDrawer } from './InvoiceDetailDrawer';
import { deriveInvoiceStatus } from './invoiceService';
import { RecordPaymentModal } from './RecordPaymentModal';

const PAGE_SIZE = 10;

export function InvoicesPage() {
  const { db, currency, timezone } = useErp();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramInvoiceId = searchParams.get('invoiceId');
  const paramStatus = searchParams.get('status');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(
    null,
  );
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    if (paramInvoiceId) {
      setSelectedInvoiceId(paramInvoiceId);
    }
  }, [paramInvoiceId]);

  useEffect(() => {
    if (
      paramStatus &&
      (INVOICE_STATUSES as readonly string[]).includes(paramStatus)
    ) {
      setStatusFilter(paramStatus as InvoiceStatus);
    }
  }, [paramStatus]);

  const refToday = todayISO(undefined, timezone);

  const customerMap = useMemo(
    () => new Map(db.customers.map((c) => [c.id, c])),
    [db.customers],
  );

  const enrichedInvoices = useMemo(
    () =>
      db.invoices.map((inv) => ({
        invoice: inv,
        liveStatus: deriveInvoiceStatus(inv, refToday),
      })),
    [db.invoices, refToday],
  );

  const totals = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let outstanding = 0;
    let overdueCount = 0;
    for (const { invoice, liveStatus } of enrichedInvoices) {
      if (liveStatus === 'Draft') continue;
      billed += invoice.total;
      collected += invoice.amountPaid;
      outstanding += invoice.balanceDue;
      if (liveStatus === 'Overdue') overdueCount += 1;
    }
    return { billed, collected, outstanding, overdueCount };
  }, [enrichedInvoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedInvoices
      .filter(({ invoice, liveStatus }) => {
        if (statusFilter !== 'ALL' && liveStatus !== statusFilter) {
          return false;
        }
        if (!q) return true;
        const cust = customerMap.get(invoice.customerId);
        return (
          invoice.invoiceNumber.toLowerCase().includes(q) ||
          invoice.orderNumber.toLowerCase().includes(q) ||
          (cust?.companyName || cust?.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        b.invoice.issueDate.localeCompare(a.invoice.issueDate),
      );
  }, [enrichedInvoices, statusFilter, search, customerMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const selectedInvoice = useMemo(
    () => db.invoices.find((i) => i.id === selectedInvoiceId) ?? null,
    [db.invoices, selectedInvoiceId],
  );

  return (
    <div>
      <PageHeader
        title="Invoices & Payments"
        description="Track receivables, record partial or full payments atomically, and email PDF invoices and receipts."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            Generate Invoice
          </button>
        }
      />

      {/* Receivables Strip */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-4">
          <p className="text-xs font-medium text-[#64657e]">Total Billed</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-navy-900">
            {formatCurrency(totals.billed, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-4">
          <p className="text-xs font-medium text-[#64657e]">Collected</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">
            {formatCurrency(totals.collected, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-4">
          <p className="text-xs font-medium text-[#64657e]">Outstanding A/R</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-navy-900">
            {formatCurrency(totals.outstanding, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-4">
          <p className="text-xs font-medium text-[#64657e]">Overdue Invoices</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-rose-700">
            {totals.overdueCount}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[#e6e5f5] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8a8ba6]" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search invoice #, order #, customer..."
            className="w-full rounded-xl border border-[#dfdef0] py-2 pr-3 pl-9 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...INVOICE_STATUSES] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => {
                setStatusFilter(status);
                setPage(1);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                statusFilter === status
                  ? 'bg-lavender-600 text-white'
                  : 'bg-[#f4f4fa] text-[#52536b] hover:bg-lavender-50 hover:text-navy-900'
              }`}
            >
              {status === 'ALL' ? 'All Invoices' : status}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-6 w-6" />}
          title={
            db.invoices.length === 0
              ? 'No invoices generated yet'
              : 'No matching invoices'
          }
          description={
            db.invoices.length === 0
              ? 'Generate an invoice from any confirmed sales order to track due dates, collect payments, and email PDF receipts.'
              : 'Try adjusting your search or invoice status filter.'
          }
          action={
            db.invoices.length === 0 && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
              >
                <Plus className="h-4 w-4" />
                Generate First Invoice
              </button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Issued / Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {paged.map(({ invoice, liveStatus }) => {
                  const cust = customerMap.get(invoice.customerId);
                  return (
                    <tr
                      key={invoice.id}
                      onClick={() => setSelectedInvoiceId(invoice.id)}
                      className="cursor-pointer transition hover:bg-lavender-50/40"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-navy-900">
                          {invoice.invoiceNumber}
                        </p>
                        <p className="text-xs text-[#8a8ba6]">
                          Order {invoice.orderNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-medium text-navy-900">
                        {cust?.companyName || cust?.name || 'Customer'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#52536b]">
                        <p>{formatDate(invoice.issueDate)}</p>
                        <p className="text-[#8a8ba6]">
                          Due {formatDate(invoice.dueDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <InvoiceStatusBadge status={liveStatus} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#52536b]">
                        {formatCurrency(invoice.total, currency)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          invoice.balanceDue > 0
                            ? 'text-navy-900'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(invoice.balanceDue, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={filtered.length}
            onPageChange={setPage}
          />
        </div>
      )}

      <CreateInvoiceModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(invId) => setSelectedInvoiceId(invId)}
      />

      <InvoiceDetailDrawer
        invoice={selectedInvoice}
        onClose={() => {
          setSelectedInvoiceId(null);
          if (paramInvoiceId) {
            router.replace('/invoices');
          }
        }}
        onRecordPayment={(inv) => setPaymentInvoice(inv)}
      />

      <RecordPaymentModal
        open={Boolean(paymentInvoice)}
        onClose={() => setPaymentInvoice(null)}
        invoice={paymentInvoice}
      />
    </div>
  );
}
