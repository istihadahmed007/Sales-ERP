import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Send,
  XCircle,
} from 'lucide-react';
import { QuoteStatusBadge } from '../../components/ui/Badge';
import { Drawer } from '../../components/ui/Drawer';
import { ConfirmDialog } from '../../components/ui/Modal';
import type { Quote, QuoteStatus } from '../../types/erp';
import { formatDate } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import type { StockConflict } from '../orders/orderService';
import { StockConflictModal } from '../orders/StockConflictModal';
import { useErp } from '../store/useErp';

interface QuoteDetailDrawerProps {
  quote: Quote | null;
  onClose: () => void;
  onEdit: (quote: Quote) => void;
}

export function QuoteDetailDrawer({
  quote,
  onClose,
  onEdit,
}: QuoteDetailDrawerProps) {
  const { db, updateQuoteStatus, convertQuoteToOrder } = useErp();
  const navigate = useNavigate();

  const [pendingStatusChange, setPendingStatusChange] =
    useState<QuoteStatus | null>(null);
  const [confirmConvertOpen, setConfirmConvertOpen] = useState(false);
  const [conflicts, setConflicts] = useState<StockConflict[]>([]);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);

  if (!quote) return null;

  const customer = db.customers.find((c) => c.id === quote.customerId);
  const customerName = customer
    ? customer.companyName || customer.name
    : 'Unknown Customer';
  const linkedOrder = quote.convertedOrderId
    ? db.orders.find((o) => o.id === quote.convertedOrderId)
    : null;

  const exceedsDiscount =
    db.settings.automation.enableHighDiscountManagerAlert &&
    quote.discountPercent >
      db.settings.automation.quoteDiscountThresholdPercent;

  const handleConvert = () => {
    const res = convertQuoteToOrder(quote.id);
    if (res.ok) {
      setConflictModalOpen(false);
      onClose();
      navigate(`/orders?orderId=${res.order.id}`);
    } else if (res.conflicts.length > 0) {
      setConflicts(res.conflicts);
      setConflictModalOpen(true);
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(quote)}
        onClose={onClose}
        title={quote.quoteNumber}
        subtitle={`${customerName} • Rep: ${quote.owner}`}
        headerActions={
          !quote.convertedOrderId && (
            <button
              type="button"
              onClick={() => onEdit(quote)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit
            </button>
          )
        }
      >
        <div className="space-y-5">
          {exceedsDiscount && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Manager Approval Alert</p>
                <p>
                  Quote discount of {quote.discountPercent}% exceeds the{' '}
                  {db.settings.automation.quoteDiscountThresholdPercent}%
                  threshold.
                </p>
              </div>
            </div>
          )}

          {/* Status & Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <QuoteStatusBadge status={quote.status} />
                {linkedOrder && (
                  <Link
                    to={`/orders?orderId=${linkedOrder.id}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 hover:underline"
                  >
                    Order {linkedOrder.orderNumber}
                  </Link>
                )}
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                Issued: {formatDate(quote.issueDate)} • Expires:{' '}
                {formatDate(quote.expiryDate)}
              </p>
            </div>
            <p className="text-xl font-semibold text-navy-900 tabular-nums">
              {formatCurrency(quote.total)}
            </p>
          </div>

          {/* Workflow Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {quote.status === 'Draft' && (
              <button
                type="button"
                onClick={() => updateQuoteStatus(quote.id, 'Sent')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3 py-2 text-xs font-medium text-white hover:bg-lavender-700"
              >
                <Send className="h-3.5 w-3.5" />
                Mark as Sent
              </button>
            )}

            {(quote.status === 'Draft' || quote.status === 'Sent') && (
              <>
                <button
                  type="button"
                  onClick={() => updateQuoteStatus(quote.id, 'Accepted')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Mark Accepted
                </button>
                <button
                  type="button"
                  onClick={() => setPendingStatusChange('Rejected')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => setPendingStatusChange('Expired')}
                  className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                >
                  Mark Expired
                </button>
              </>
            )}

            {quote.status === 'Accepted' && !quote.convertedOrderId && (
              <button
                type="button"
                onClick={() => setConfirmConvertOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-4 py-2 text-xs font-semibold text-white hover:bg-lavender-700"
              >
                <ClipboardList className="h-4 w-4" />
                Convert to Sales Order
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Line Items */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Line Items ({quote.lineItems.length})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-[#e8e7f5]">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-[#fafafe] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">SKU / Product</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Unit Price</th>
                    <th className="px-3 py-2.5 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quote.lineItems.map((li) => {
                    const prod = db.products.find((p) => p.id === li.productId);
                    const insufficient =
                      !quote.convertedOrderId &&
                      prod &&
                      li.quantity > prod.stockQuantity;
                    return (
                      <tr key={li.id}>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-navy-900">
                            {li.productName}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            <span className="font-mono">{li.sku}</span> •{' '}
                            {li.unit}
                            {prod && (
                              <span
                                className={
                                  insufficient
                                    ? 'ml-1.5 font-semibold text-rose-600'
                                    : 'ml-1.5 text-slate-400'
                                }
                              >
                                ({prod.stockQuantity} in stock)
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {li.quantity}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatCurrency(li.unitPrice)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                          {formatCurrency(li.lineTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Totals */}
          <div className="rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4 text-sm">
            <dl className="space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd>{formatCurrency(quote.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Discount ({quote.discountPercent}%)</dt>
                <dd>−{formatCurrency(quote.discountAmount)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Tax ({quote.taxRate}%)</dt>
                <dd>{formatCurrency(quote.taxAmount)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#e8e7f5] pt-2 text-base font-semibold text-navy-900">
                <dt>Total</dt>
                <dd>{formatCurrency(quote.total)}</dd>
              </div>
            </dl>
          </div>

          {quote.notes && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Notes
              </h3>
              <p className="mt-1 rounded-lg border border-[#e8e7f5] bg-white p-3 text-xs leading-relaxed text-slate-700">
                {quote.notes}
              </p>
            </div>
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        open={Boolean(pendingStatusChange)}
        onClose={() => setPendingStatusChange(null)}
        onConfirm={() => {
          if (pendingStatusChange) {
            updateQuoteStatus(quote.id, pendingStatusChange);
          }
        }}
        title={`Mark quote as ${pendingStatusChange}?`}
        description={`Change ${quote.quoteNumber} status to ${pendingStatusChange}? You can still inspect the record anytime.`}
        confirmLabel={`Mark ${pendingStatusChange}`}
        tone={pendingStatusChange === 'Rejected' ? 'danger' : 'primary'}
      />

      <ConfirmDialog
        open={confirmConvertOpen}
        onClose={() => setConfirmConvertOpen(false)}
        onConfirm={handleConvert}
        title="Convert Quote to Sales Order?"
        description={`Converting ${quote.quoteNumber} (${formatCurrency(quote.total)}) will verify inventory availability and allocate stock for all ${quote.lineItems.length} line item(s).`}
        confirmLabel="Convert to Order"
      />

      <StockConflictModal
        open={conflictModalOpen}
        onClose={() => setConflictModalOpen(false)}
        conflicts={conflicts}
        onRetryOrder={handleConvert}
        onEditSource={() => onEdit(quote)}
        editSourceLabel="Edit Quote Quantities"
      />
    </>
  );
}
