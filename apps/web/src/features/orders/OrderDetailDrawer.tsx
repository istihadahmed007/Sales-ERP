'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  DELIVERY_STATUSES,
  ORDER_STATUSES,
  type DeliveryStatus,
  type OrderStatus,
  type SalesOrder,
} from '@salesflow/shared-types';
import { ArrowRight, Mail, Receipt } from 'lucide-react';
import {
  DeliveryStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useErp } from '@/features/store/useErp';
import { formatDate } from '@/utils/date';
import { formatCurrency } from '@/utils/format';

export function OrderDetailDrawer({
  order,
  onClose,
  onOpenCreateInvoice,
}: {
  order: SalesOrder | null;
  onClose: () => void;
  onOpenCreateInvoice: (orderId: string) => void;
}) {
  const {
    db,
    currency,
    updateOrderStatus,
    updateOrderDeliveryStatus,
    openEmailComposer,
    pushToast,
  } = useErp();

  const [pendingCancel, setPendingCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  const customer = useMemo(
    () =>
      order
        ? db.customers.find((c) => c.id === order.customerId) ?? null
        : null,
    [db.customers, order],
  );

  const linkedInvoice = useMemo(
    () =>
      order ? db.invoices.find((i) => i.orderId === order.id) ?? null : null,
    [db.invoices, order],
  );

  if (!order) return null;

  const isCancelled = order.status === 'Cancelled';

  const handleStatusChange = async (next: OrderStatus) => {
    if (next === 'Cancelled' && order.status !== 'Cancelled') {
      setPendingCancel(true);
      return;
    }
    setBusy(true);
    try {
      await updateOrderStatus(order.id, next);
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

  const handleDeliveryChange = async (next: DeliveryStatus) => {
    setBusy(true);
    try {
      await updateOrderDeliveryStatus(order.id, next);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Delivery update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(order)}
        onClose={onClose}
        title={order.orderNumber}
        subtitle={`${customer?.companyName || customer?.name || 'Customer'} · Ordered ${formatDate(order.orderDate)}`}
        headerActions={
          <div className="flex items-center gap-1.5">
            <OrderStatusBadge status={order.status} />
            <DeliveryStatusBadge status={order.deliveryStatus} />
          </div>
        }
      >
        <div className="space-y-5">
          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {!linkedInvoice && !isCancelled && (
              <button
                type="button"
                onClick={() => onOpenCreateInvoice(order.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-lavender-700"
              >
                <Receipt className="h-3.5 w-3.5" />
                Generate Invoice
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                openEmailComposer({
                  toEmail: customer?.email ?? '',
                  recipientLabel: customer?.companyName || customer?.name || '',
                  customerId: order.customerId,
                  contactId: order.contactId ?? customer?.contactId ?? null,
                  orderId: order.id,
                  templateKey: 'order_confirmation',
                  subject: `Order Confirmation ${order.orderNumber} — ${db.settings.companyName}`,
                  bodyText: `Hello ${customer?.name || 'there'},\n\nThank you for your order ${order.orderNumber} placed on ${order.orderDate} totaling ${formatCurrency(order.total, currency)}.\n\nCurrent status: ${order.status} (${order.deliveryStatus}).\n\nBest regards,\n${order.owner}`,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
            >
              <Mail className="h-3.5 w-3.5 text-lavender-600" />
              Send Confirmation Email
            </button>

            {linkedInvoice && (
              <Link
                href={`/invoices?invoiceId=${linkedInvoice.id}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                View Invoice {linkedInvoice.invoiceNumber}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>

          {/* Workflow Controls */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#ececf7] bg-[#fafafe] p-3.5 sm:grid-cols-3">
            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Order Status
              </p>
              <select
                disabled={isCancelled || busy}
                value={order.status}
                onChange={(e) =>
                  handleStatusChange(e.target.value as OrderStatus)
                }
                className="mt-1 w-full rounded-lg border border-[#dfdef0] bg-white px-2.5 py-1.5 text-xs font-medium text-navy-900 disabled:bg-[#f4f4fa]"
              >
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Delivery Status
              </p>
              <select
                disabled={isCancelled || busy}
                value={order.deliveryStatus}
                onChange={(e) =>
                  handleDeliveryChange(e.target.value as DeliveryStatus)
                }
                className="mt-1 w-full rounded-lg border border-[#dfdef0] bg-white px-2.5 py-1.5 text-xs font-medium text-navy-900 disabled:bg-[#f4f4fa]"
              >
                {DELIVERY_STATUSES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
                Payment Status
              </p>
              <div className="mt-1.5">
                <PaymentStatusBadge status={order.paymentStatus} />
              </div>
            </div>
          </div>

          {order.quoteNumber && (
            <p className="text-xs text-[#64657e]">
              Converted from Quote{' '}
              <strong className="text-navy-900">{order.quoteNumber}</strong> ·
              Rep: <strong className="text-navy-900">{order.owner}</strong>
            </p>
          )}

          {/* Items */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
              Allocated Items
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
                  {order.lineItems.map((item) => (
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

          <div className="rounded-xl border border-[#ececf7] bg-[#fafafe] p-4 text-sm">
            <div className="space-y-1.5">
              <div className="flex justify-between text-[#64657e]">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium text-navy-900">
                  {formatCurrency(order.subtotal, currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64657e]">
                <span>Discount ({order.discountPercent}%)</span>
                <span className="tabular-nums text-rose-600">
                  -{formatCurrency(order.discountAmount, currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64657e]">
                <span>Tax ({order.taxRate}%)</span>
                <span className="tabular-nums font-medium text-navy-900">
                  {formatCurrency(order.taxAmount, currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#e5e4f3] pt-2 text-base font-bold text-navy-900">
                <span>Order Total</span>
                <span className="tabular-nums">
                  {formatCurrency(order.total, currency)}
                </span>
              </div>
            </div>
          </div>

          {order.notes && (
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
                Order Notes
              </h3>
              <p className="whitespace-pre-wrap rounded-xl border border-[#ececf7] bg-white p-3 text-sm text-[#52536b]">
                {order.notes}
              </p>
            </div>
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        open={pendingCancel}
        onClose={() => setPendingCancel(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await updateOrderStatus(order.id, 'Cancelled');
          } catch (err) {
            pushToast({
              type: 'error',
              title: 'Cancellation failed',
              description: err instanceof Error ? err.message : undefined,
            });
          } finally {
            setBusy(false);
          }
        }}
        title={`Cancel ${order.orderNumber} and restock inventory?`}
        description="Cancelling this order runs a database transaction that restores allocated item quantities back to inventory and writes audit log entries."
        confirmLabel="Cancel Order & Restock"
        tone="danger"
      />
    </>
  );
}
