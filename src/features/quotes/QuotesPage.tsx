import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  FileSpreadsheet,
  Plus,
  Search,
} from 'lucide-react';
import { Badge, QuoteStatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { QUOTE_STATUSES, type Quote } from '../../types/erp';
import { formatDate } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { useErp } from '../store/useErp';
import { QuoteDetailDrawer } from './QuoteDetailDrawer';
import { QuoteEditorModal } from './QuoteEditorModal';

export function QuotesPage() {
  const { db } = useErp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [customerFilter, setCustomerFilter] = useState('ALL');

  const newForCustomerParam = searchParams.get('newForCustomer');
  const leadIdParam = searchParams.get('leadId');

  const [editorOpen, setEditorOpen] = useState(Boolean(newForCustomerParam));
  const [editingQuote, setEditingQuote] = useState<Quote | null>(null);
  const [defaultCustomerId, setDefaultCustomerId] = useState<string | null>(
    newForCustomerParam,
  );
  const [defaultLeadId, setDefaultLeadId] = useState<string | null>(
    leadIdParam,
  );
  const selectedQuoteId = searchParams.get('quoteId');

  const threshold = db.settings.automation.quoteDiscountThresholdPercent;

  const filteredQuotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.quotes
      .filter((quote) => {
        if (statusFilter !== 'ALL' && quote.status !== statusFilter) return false;
        if (customerFilter !== 'ALL' && quote.customerId !== customerFilter) {
          return false;
        }
        if (q) {
          const customer = db.customers.find((c) => c.id === quote.customerId);
          const custName = (
            customer?.companyName ||
            customer?.name ||
            ''
          ).toLowerCase();
          return (
            quote.quoteNumber.toLowerCase().includes(q) ||
            custName.includes(q) ||
            quote.owner.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  }, [customerFilter, db.customers, db.quotes, query, statusFilter]);

  const selectedQuote = useMemo(
    () => db.quotes.find((q) => q.id === selectedQuoteId) ?? null,
    [db.quotes, selectedQuoteId],
  );

  const openQuoteDrawer = (quoteId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('quoteId', quoteId);
    setSearchParams(next, { replace: true });
  };

  const closeQuoteDrawer = () => {
    if (searchParams.has('quoteId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('quoteId');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quotes"
        description="Build catalog quotes, monitor discount thresholds, and convert accepted quotes into orders."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingQuote(null);
              setDefaultCustomerId(null);
              setDefaultLeadId(null);
              setEditorOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            New Quote
          </button>
        }
      />

      {/* Search & Filters */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search quote #, customer, rep..."
              aria-label="Search quotes"
              className="w-full rounded-lg border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter quotes by status"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Statuses</option>
            {QUOTE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            aria-label="Filter quotes by customer"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Customers</option>
            {db.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName || c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Quotes Table */}
      {filteredQuotes.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="h-5 w-5" />}
          title="No quotes found"
          description="Create a new wholesale quote from your product catalog or adjust filters."
          action={
            <button
              type="button"
              onClick={() => {
                setEditingQuote(null);
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              Create Quote
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Quote #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Issue / Expiry</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Discount</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQuotes.map((quote) => {
                  const cust = db.customers.find(
                    (c) => c.id === quote.customerId,
                  );
                  const custName = cust
                    ? cust.companyName || cust.name
                    : 'Unknown Customer';
                  const highDiscount =
                    db.settings.automation.enableHighDiscountManagerAlert &&
                    (quote.status === 'Draft' || quote.status === 'Sent') &&
                    quote.discountPercent > threshold;
                  const linkedOrder = quote.convertedOrderId
                    ? db.orders.find((o) => o.id === quote.convertedOrderId)
                    : null;

                  return (
                    <tr key={quote.id} className="hover:bg-lavender-50/40">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openQuoteDrawer(quote.id)}
                          className="font-mono text-xs font-semibold text-lavender-700 hover:underline"
                        >
                          {quote.quoteNumber}
                        </button>
                        <p className="text-xs text-slate-500">
                          {quote.lineItems.length} item
                          {quote.lineItems.length === 1 ? '' : 's'} •{' '}
                          {quote.owner}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <Link
                          to={`/customers/${quote.customerId}`}
                          className="font-medium text-navy-900 hover:text-lavender-700"
                        >
                          {custName}
                        </Link>
                      </td>

                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                        <p>{formatDate(quote.issueDate)}</p>
                        <p className="text-slate-400">
                          Exp {formatDate(quote.expiryDate)}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <QuoteStatusBadge status={quote.status} />
                          {linkedOrder && (
                            <Link
                              to={`/orders?orderId=${linkedOrder.id}`}
                              className="text-xs font-medium text-emerald-700 hover:underline"
                            >
                              {linkedOrder.orderNumber}
                            </Link>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right tabular-nums">
                        <span className="text-slate-700">
                          {quote.discountPercent}%
                        </span>
                        {highDiscount && (
                          <div className="mt-0.5 flex justify-end">
                            <Badge tone="amber" className="text-[10px]">
                              <AlertTriangle className="h-3 w-3" /> Manager alert
                            </Badge>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatCurrency(quote.total)}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openQuoteDrawer(quote.id)}
                          className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                        >
                          {quote.status === 'Accepted' && !quote.convertedOrderId
                            ? 'Review & Convert'
                            : 'View'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <QuoteEditorModal
        open={editorOpen}
        onClose={() => {
          setEditorOpen(false);
          if (searchParams.has('newForCustomer')) {
            const next = new URLSearchParams(searchParams);
            next.delete('newForCustomer');
            next.delete('leadId');
            setSearchParams(next, { replace: true });
          }
        }}
        editingQuote={editingQuote}
        defaultCustomerId={defaultCustomerId}
        defaultLeadId={defaultLeadId}
      />

      <QuoteDetailDrawer
        quote={selectedQuote}
        onClose={closeQuoteDrawer}
        onEdit={(quote) => {
          setEditingQuote(quote);
          setEditorOpen(true);
        }}
      />
    </div>
  );
}
