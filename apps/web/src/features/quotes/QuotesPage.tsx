'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { QUOTE_STATUSES, type Quote, type QuoteStatus } from '@salesflow/shared-types';
import {
  FileText,
  Plus,
  Search,
  ShoppingBag,
} from 'lucide-react';
import { QuoteStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import type { StockConflict } from '@/features/orders/orderService';
import { StockConflictModal } from '@/features/orders/StockConflictModal';
import { useErp } from '@/features/store/useErp';
import { formatDate } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { QuoteDetailDrawer } from './QuoteDetailDrawer';
import { QuoteEditorModal } from './QuoteEditorModal';

const PAGE_SIZE = 10;

export function QuotesPage() {
  const { db, currency, convertQuoteToOrder, pushToast } = useErp();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<QuoteStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<Quote | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [stockConflicts, setStockConflicts] = useState<StockConflict[] | null>(
    null,
  );
  const [prefillCustomerId, setPrefillCustomerId] = useState<
    string | undefined
  >(undefined);
  const [prefillLeadId, setPrefillLeadId] = useState<string | null>(null);

  useEffect(() => {
    const qId = searchParams.get('quoteId');
    const cId = searchParams.get('customerId');
    const lId = searchParams.get('leadId');
    const createParam = searchParams.get('new');
    if (qId) {
      setSelectedQuoteId(qId);
    }
    if (createParam === '1' || cId) {
      setPrefillCustomerId(cId || undefined);
      setPrefillLeadId(lId || null);
      setEditingQuote(null);
      setEditorOpen(true);
    }
  }, [searchParams]);

  const customerMap = useMemo(
    () => new Map(db.customers.map((c) => [c.id, c])),
    [db.customers],
  );

  const filteredQuotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.quotes]
      .filter((quote) => {
        if (statusFilter !== 'ALL' && quote.status !== statusFilter) {
          return false;
        }
        if (!q) return true;
        const cust = customerMap.get(quote.customerId);
        return (
          quote.quoteNumber.toLowerCase().includes(q) ||
          quote.owner.toLowerCase().includes(q) ||
          (cust?.companyName || cust?.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  }, [db.quotes, statusFilter, search, customerMap]);

  const totalPages = Math.max(1, Math.ceil(filteredQuotes.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedQuotes = filteredQuotes.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const selectedQuote = useMemo(
    () => db.quotes.find((q) => q.id === selectedQuoteId) ?? null,
    [db.quotes, selectedQuoteId],
  );

  const handleConvert = async (quoteId: string) => {
    try {
      const result = await convertQuoteToOrder(quoteId);
      if (result.ok && result.orderId) {
        setSelectedQuoteId(null);
        router.push(`/orders?orderId=${result.orderId}`);
      } else if (result.conflicts && result.conflicts.length > 0) {
        setStockConflicts(result.conflicts);
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Quote conversion failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div>
      <PageHeader
        title="Quotes"
        description="Build customer proposals, email PDF quotes, and convert approved quotes into confirmed orders."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingQuote(null);
              setPrefillCustomerId(undefined);
              setPrefillLeadId(null);
              setEditorOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            Create Quote
          </button>
        }
      />

      {/* Filter Bar */}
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
            placeholder="Search quote number, customer, rep..."
            className="w-full rounded-xl border border-[#dfdef0] py-2 pr-3 pl-9 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...QUOTE_STATUSES] as const).map((status) => (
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
              {status === 'ALL' ? 'All Statuses' : status}
            </button>
          ))}
        </div>
      </div>

      {filteredQuotes.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title={db.quotes.length === 0 ? 'No quotes created yet' : 'No matching quotes'}
          description={
            db.quotes.length === 0
              ? 'Create your first customer quote from real catalog items to send PDFs and convert accepted deals to sales orders.'
              : 'Try adjusting your search query or quote status filter.'
          }
          action={
            db.quotes.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setEditingQuote(null);
                  setEditorOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
              >
                <Plus className="h-4 w-4" />
                Create First Quote
              </button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-4 py-3">Quote #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Issued</th>
                  <th className="px-4 py-3">Expiry</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {pagedQuotes.map((quote) => {
                  const customer = customerMap.get(quote.customerId);
                  return (
                    <tr
                      key={quote.id}
                      onClick={() => setSelectedQuoteId(quote.id)}
                      className="cursor-pointer transition hover:bg-lavender-50/40"
                    >
                      <td className="px-4 py-3 font-semibold text-navy-900">
                        {quote.quoteNumber}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-navy-900">
                          {customer?.companyName || customer?.name || 'Unknown'}
                        </p>
                        <p className="text-xs text-[#8a8ba6]">{quote.owner}</p>
                      </td>
                      <td className="px-4 py-3 text-[#52536b]">
                        {formatDate(quote.issueDate)}
                      </td>
                      <td className="px-4 py-3 text-[#52536b]">
                        {formatDate(quote.expiryDate)}
                      </td>
                      <td className="px-4 py-3">
                        <QuoteStatusBadge status={quote.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy-900">
                        {formatCurrency(quote.total, currency)}
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!quote.convertedOrderId &&
                        quote.status !== 'Rejected' &&
                        quote.status !== 'Expired' ? (
                          <button
                            type="button"
                            onClick={() => handleConvert(quote.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-lavender-200 bg-lavender-50 px-2.5 py-1 text-xs font-semibold text-lavender-700 hover:bg-lavender-100"
                          >
                            <ShoppingBag className="h-3 w-3" />
                            Convert
                          </button>
                        ) : quote.convertedOrderId ? (
                          <span className="text-xs font-medium text-emerald-700">
                            Converted
                          </span>
                        ) : (
                          <span className="text-xs text-[#8a8ba6]">
                            {quote.status}
                          </span>
                        )}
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
            totalItems={filteredQuotes.length}
            onPageChange={setPage}
          />
        </div>
      )}

      <QuoteEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        editingQuote={editingQuote}
        prefillCustomerId={prefillCustomerId}
        prefillLeadId={prefillLeadId}
      />

      <QuoteDetailDrawer
        quote={selectedQuote}
        onClose={() => setSelectedQuoteId(null)}
        onEdit={(q) => {
          setEditingQuote(q);
          setEditorOpen(true);
        }}
        onConvertToOrder={handleConvert}
      />

      <StockConflictModal
        open={Boolean(stockConflicts)}
        onClose={() => setStockConflicts(null)}
        conflicts={stockConflicts ?? []}
        contextTitle="Cannot Convert Quote to Order"
      />
    </div>
  );
}
