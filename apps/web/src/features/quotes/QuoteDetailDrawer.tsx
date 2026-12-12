'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { QUOTE_STATUSES, type Quote, type QuoteStatus } from '@salesflow/shared-types';
import {
  ArrowRight,
  Download,
  Edit3,
  Mail,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { QuoteStatusBadge } from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useErp } from '@/features/store/useErp';
import { formatDate } from '@/utils/date';
import { formatCurrency } from '@/utils/format';

export function QuoteDetailDrawer({
  quote,
  onClose,
  onEdit,
  onConvertToOrder,
}: {
  quote: Quote | null;
  onClose: () => void;
  onEdit: (quote: Quote) => void;
  onConvertToOrder: (quoteId: string) => Promise<void>;
}) {
  const {
    db,
    currency,
    setQuoteStatus,
    deleteQuote,
    downloadQuotePdf,
    openEmailComposer,
    pushToast,
  } = useErp();

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const customer = useMemo(
    () =>
      quote
        ? db.customers.find((c) => c.id === quote.customerId) ?? null
        : null,
    [db.customers, quote],
  );

  const convertedOrder = useMemo(
    () =>
      quote?.convertedOrderId
        ? db.orders.find((o) => o.id === quote.convertedOrderId) ?? null
        : null,
    [db.orders, quote],
  );

  if (!quote) return null;

  const isConverted = Boolean(quote.convertedOrderId);

  const handleStatusChange = async (nextStatus: QuoteStatus) => {
    setBusy(true);
    try {
      await setQuoteStatus(quote.id, nextStatus);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSendQuoteEmail = () => {
    openEmailComposer({
      toEmail: customer?.email ?? '',
      recipientLabel: customer?.companyName || customer?.name || '',
      customerId: quote.customerId,
      contactId: quote.contactId ?? customer?.contactId ?? null,
      leadId: quote.leadId,
      quoteId: quote.id,
      attachmentType: 'QUOTE_PDF',
      attachmentId: quote.id,
      templateKey: 'quote_sent',
      subject: `Quote ${quote.quoteNumber} from ${db.settings.companyName}`,
      bodyText: `Hello ${customer?.name || 'there'},\n\nPlease find attached Quote ${quote.quoteNumber} totaling ${formatCurrency(quote.total, currency)}, valid until ${quote.expiryDate}.\n\nLet us know if you would like to proceed.\n\nBest regards,\n${quote.owner}`,
    });
  };

  return (
    <>
      <Drawer
        open={Boolean(quote)}
        onClose={onClose}
        title={quote.quoteNumber}
        subtitle={`${customer?.companyName || customer?.name || 'Unknown Customer'} · Issued ${formatDate(quote.issueDate)}`}
        headerActions={<QuoteStatusBadge status={quote.status} />}
      >
        <div className="space-y-5">
          {/* Primary actions */}
          <div className="flex flex-wrap items-center gap-2">
            {!isConverted &&
              quote.status !== 'Rejected' &&
              quote.status !== 'Expired' && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onConvertToOrder(quote.id);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                Convert to Order
              </button>
            )}

            <button
              type="button"
              onClick={handleSendQuoteEmail}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
            >
              <Mail className="h-3.5 w-3.5 text-lavender-600" />
              Email Quote PDF
            </button>

            <button
              type="button"
              onClick={() =>
                void downloadQuotePdf(quote.id, quote.quoteNumber).catch(
                  (err) => {
                    pushToast({
                      type: 'error',
                      title: 'PDF download failed',
                      description:
                        err instanceof Error ? err.message : undefined,
                    });
                  },
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>

            {!isConverted && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(quote);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit
              </button>
            )}

            {!isConverted && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>

          {convertedOrder && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
              <span>
                Converted to Sales Order{' '}
                <strong>{convertedOrder.orderNumber}</strong>
              </span>
              <Link
                href={`/orders?orderId=${convertedOrder.id}`}
                onClick={onClose}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
              >
                View Order <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          {/* Metadata & Status Switcher */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#ececf7] bg-[#fafafe] p-3.5 text-sm sm:grid-cols-4">
            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Owner
              </p>
              <p className="mt-0.5 font-medium text-navy-900">{quote.owner}</p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Expiry Date
              </p>
              <p className="mt-0.5 font-medium text-navy-900">
                {formatDate(quote.expiryDate)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Status
              </p>
              <select
                disabled={isConverted || busy}
                value={quote.status}
                onChange={(e) => handleStatusChange(e.target.value as QuoteStatus)}
                className="mt-0.5 w-full rounded-lg border border-[#dfdef0] bg-white px-2 py-1 text-xs font-medium text-navy-900 disabled:bg-[#f4f4fa]"
              >
                {QUOTE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Customer Link
              </p>
              {customer ? (
                <Link
                  href={`/customers/${customer.id}`}
                  onClick={onClose}
                  className="mt-0.5 inline-block truncate font-medium text-lavender-700 hover:underline"
                >
                  {customer.companyName || customer.name}
                </Link>
              ) : (
                <p className="mt-0.5 text-[#8a8ba6]">—</p>
              )}
            </div>
          </div>

          {/* Line Items */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
              Line Items
            </h3>
            <div className="overflow-hidden rounded-xl border border-[#e6e5f5]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f7f7fc] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                  <tr>
                    <th className="px-3.5 py-2.5">Product</th>
                    <th className="px-3.5 py-2.5 text-right">Qty</th>
                    <th className="px-3.5 py-2.5 text-right">Unit Price</th>
                    <th className="px-3.5 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ececf7]">
                  {quote.lineItems.map((item) => (
                    <tr key={item.id} className="bg-white">
                      <td className="px-3.5 py-2.5">
                        <p className="font-medium text-navy-900">
                          {item.productName}
                        </p>
                        <p className="text-xs text-[#8a8ba6]">{item.sku}</p>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-[#52536b]">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-[#52536b]">
                        {formatCurrency(item.unitPrice, currency)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-navy-900">
                        {formatCurrency(item.lineTotal, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Summary Totals */}
          <div className="rounded-xl border border-[#ececf7] bg-[#fafafe] p-4 text-sm">
            <div className="space-y-1.5">
              <div className="flex justify-between text-[#64657e]">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium text-navy-900">
                  {formatCurrency(quote.subtotal, currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64657e]">
                <span>Discount ({quote.discountPercent}%)</span>
                <span className="tabular-nums text-rose-600">
                  -{formatCurrency(quote.discountAmount, currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64657e]">
                <span>Tax ({quote.taxRate}%)</span>
                <span className="tabular-nums font-medium text-navy-900">
                  {formatCurrency(quote.taxAmount, currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#e5e4f3] pt-2 text-base font-bold text-navy-900">
                <span>Total Quote Value</span>
                <span className="tabular-nums">
                  {formatCurrency(quote.total, currency)}
                </span>
              </div>
            </div>
          </div>

          {quote.notes && (
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
                Notes & Terms
              </h3>
              <p className="whitespace-pre-wrap rounded-xl border border-[#ececf7] bg-white p-3 text-sm text-[#52536b]">
                {quote.notes}
              </p>
            </div>
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          try {
            await deleteQuote(quote.id);
            onClose();
          } catch (err) {
            pushToast({
              type: 'error',
              title: 'Could not delete quote',
              description: err instanceof Error ? err.message : undefined,
            });
          }
        }}
        title={`Delete ${quote.quoteNumber}?`}
        description="This permanently removes the quote record. Converted quotes cannot be deleted."
        confirmLabel="Delete Quote"
        tone="danger"
      />
    </>
  );
}
