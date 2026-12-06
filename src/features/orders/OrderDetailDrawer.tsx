import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, Receipt } from 'lucide-react';
import {
  DeliveryStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '../../components/ui/Badge';
import { Drawer } from '../../components/ui/Drawer';
import { ConfirmDialog } from '../../components/ui/Modal';
import {
  DELIVERY_STATUSES,
  ORDER_STATUSES,
  type DeliveryStatus,
  type OrderStatus,
  type SalesOrder,
} from '../../types/erp';
import { formatDate } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { CreateInvoiceModal } from '../invoices/CreateInvoiceModal';
import { useErp } from '../store/useErp';

interface OrderDetailDrawerProps {
  order: SalesOrder | null;
  onClose: () => void;
}

export function OrderDetailDrawer({ order, onClose }: OrderDetailDrawerProps) {
  const { db, updateOrderStatus, updateOrderDeliveryStatus, cancelOrder } =
    useErp();
  const navigate = useNavigate();

  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);

  if (!order) return null;

  const customer = db.customers.find((c) => c.id === order.customerId);
  const customerName = customer
    ? customer.companyName || customer.name
    : 'Unknown Customer';
  const linkedInvoice = db.invoices.find((i) => i.orderId === order.id);
  const isCancelled = order.status === 'Cancelled';

  return (
    <>
      <Drawer
        open={Boolean(order)}
        onClose={onClose}
        title={order.orderNumber}
        subtitle={`${customerName} • Order Date: ${formatDate(order.orderDate)} • Rep: ${order.owner}`}
      >
        <div className="space-y-5">
          {/* Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <OrderStatusBadge status={order.status} />
                <DeliveryStatusBadge status={order.deliveryStatus} />
                <PaymentStatusBadge status={order.paymentStatus} />
              </div>
              {order.quoteNumber && (
                <p className="text-xs text-slate-500">
                  Source Quote:{' '}
                  <Link
                    to={`/quotes?quoteId=${order.quoteId}`}
                    onClick={onClose}
                    className="font-mono font-medium text-lavender-700 hover:underline"
                  >
                    {order.quoteNumber}
                  </Link>
                </p>
              )}
            </div>

            <p className="text-xl font-semibold text-navy-900 tabular-nums">
              {formatCurrency(order.total)}
            </p>
          </div>

          {/* Fulfillment & Billing Controls */}
          {!isCancelled && (
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#e8e7f5] bg-white p-4 sm:grid-cols-2">
              <div>
                <label
                  className="mb-1 block text-xs font-medium text-slate-600"
                  htmlFor="ord-status-ctrl"
                >
                  Order Status
                </label>
                <select
                  id="ord-status-ctrl"
                  value={order.status}
                  onChange={(e) => {
                    const next = e.target.value as OrderStatus;
                    if (next === 'Cancelled') {
                      setConfirmCancelOpen(true);
                    } else {
                      updateOrderStatus(order.id, next);
                    }
                  }}
                  className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-800 focus:border-lavender-500 focus:outline-hidden"
                >
                  {ORDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  className="mb-1 block text-xs font-medium text-slate-600"
                  htmlFor="ord-delivery-ctrl"
                >
                  Delivery Status
                </label>
                <select
                  id="ord-delivery-ctrl"
                  value={order.deliveryStatus}
                  onChange={(e) =>
                    updateOrderDeliveryStatus(
                      order.id,
                      e.target.value as DeliveryStatus,
                    )
                  }
                  className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-800 focus:border-lavender-500 focus:outline-hidden"
                >
                  {DELIVERY_STATUSES.map((ds) => (
                    <option key={ds} value={ds}>
                      {ds}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Invoice & Cancel Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {linkedInvoice ? (
              <Link
                to={`/invoices?invoiceId=${linkedInvoice.id}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
              >
                <Receipt className="h-3.5 w-3.5" />
                View Invoice ({linkedInvoice.invoiceNumber})
              </Link>
            ) : (
              !isCancelled && (
                <button
                  type="button"
                  onClick={() => setCreateInvoiceOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  Create Invoice
                </button>
              )
            )}

            {!isCancelled && !linkedInvoice && (
              <button
                type="button"
                onClick={() => setConfirmCancelOpen(true)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
              >
                <Ban className="h-3.5 w-3.5" />
                Cancel Order &amp; Restock
              </button>
            )}
          </div>

          {/* Line Items */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Line Items ({order.lineItems.length})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-[#e8e7f5]">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-[#fafafe] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">SKU / Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Unit Price</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.lineItems.map((li) => (
                    <tr key={li.id}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-navy-900">
                          {li.productName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {li.sku} • {li.unit}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {li.quantity}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(li.unitPrice)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {formatCurrency(li.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Totals */}
          <div className="rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4 text-sm">
            <dl className="space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd>{formatCurrency(order.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Discount ({order.discountPercent}%)</dt>
                <dd>−{formatCurrency(order.discountAmount)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Tax ({order.taxRate}%)</dt>
                <dd>{formatCurrency(order.taxAmount)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#e8e7f5] pt-2 text-base font-semibold text-navy-900">
                <dt>Total</dt>
                <dd>{formatCurrency(order.total)}</dd>
              </div>
            </dl>
          </div>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        onConfirm={() => cancelOrder(order.id)}
        title={`Cancel order ${order.orderNumber}?`}
        description="Cancelling this sales order will automatically return all allocated item quantities back to available inventory stock."
        confirmLabel="Cancel Order & Restock"
        tone="danger"
      />

      <CreateInvoiceModal
        open={createInvoiceOpen}
        onClose={() => setCreateInvoiceOpen(false)}
        defaultOrderId={order.id}
        onCreated={(invId) => {
          onClose();
          navigate(`/invoices?invoiceId=${invId}`);
        }}
      />
    </>
  );
}
