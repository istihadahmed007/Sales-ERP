'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { Invoice } from '@salesflow/shared-types';
import {
  ArrowRight,
  CreditCard,
  Download,
  Mail,
} from 'lucide-react';
import { InvoiceStatusBadge } from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import { useErp } from '@/features/store/useErp';
import { formatDate, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { deriveInvoiceStatus } from './invoiceService';

export function InvoiceDetailDrawer({
  invoice,
  onClose,
  onRecordPayment,
}: {
  invoice: Invoice | null;
  onClose: () => void;
  onRecordPayment: (invoice: Invoice) => void;
}) {
  const {
    db,
    currency,
    timezone,
    downloadInvoicePdf,
    openEmailComposer,
    pushToast,
  } = useErp();

  const customer = useMemo(
    () =>
      invoice
        ? db.customers.find((c) => c.id === invoice.customerId) ?? null
        : null,
    [db.customers, invoice],
  );

  if (!invoice) return null;

  const liveStatus = deriveInvoiceStatus(
    invoice,
    todayISO(undefined, timezone),
  );
  const isPaid = liveStatus === 'Paid';
  const isOverdue = liveStatus === 'Overdue';

  const openEmailWithTemplate = (mode: 'send' | 'overdue' | 'receipt') => {
    const subjectMap = {
      send: `Invoice ${invoice.invoiceNumber} from ${db.settings.companyName}`,
      overdue: `Overdue Payment Reminder: Invoice ${invoice.invoiceNumber}`,
      receipt: `Payment Receipt — Invoice ${invoice.invoiceNumber}`,
    };
    const bodyMap = {
      send: `Hello ${customer?.name || 'there'},\n\nPlease find attached Invoice ${invoice.invoiceNumber} for order ${invoice.orderNumber}.\n\nTotal: ${formatCurrency(invoice.total, currency)}\nBalance Due: ${formatCurrency(invoice.balanceDue, currency)}\nDue Date: ${invoice.dueDate}\n\nThank you for your business,\n${db.settings.companyName}`,
      overdue: `Hello ${customer?.name || 'there'},\n\nThis is a reminder that Invoice ${invoice.invoiceNumber} (due ${invoice.dueDate}) has an outstanding balance of ${formatCurrency(invoice.balanceDue, currency)}.\n\nPlease let us know when payment can be expected.\n\nBest regards,\n${db.settings.companyName}`,
      receipt: `Hello ${customer?.name || 'there'},\n\nThank you for your payment on Invoice ${invoice.invoiceNumber}.\n\nAmount Paid: ${formatCurrency(invoice.amountPaid, currency)}\nRemaining Balance: ${formatCurrency(invoice.balanceDue, currency)}\n\nBest regards,\n${db.settings.companyName}`,
    };
    const templateKeyMap: Record<'send' | 'overdue' | 'receipt', string | undefined> = {
      send: undefined,
      overdue: 'overdue_invoice',
      receipt: 'payment_receipt',
    };

    openEmailComposer({
      toEmail: customer?.email ?? '',
      recipientLabel: customer?.companyName || customer?.name || '',
      customerId: invoice.customerId,
      contactId: invoice.contactId ?? customer?.contactId ?? null,
      orderId: invoice.orderId,
      invoiceId: invoice.id,
      attachmentType: 'INVOICE_PDF',
      attachmentId: invoice.id,
      templateKey: templateKeyMap[mode],
      subject: subjectMap[mode],
      bodyText: bodyMap[mode],
    });
  };

  return (
    <Drawer
      open={Boolean(invoice)}
      onClose={onClose}
      title={invoice.invoiceNumber}
      subtitle={`${customer?.companyName || customer?.name || 'Customer'} · Due ${formatDate(invoice.dueDate)}`}
      headerActions={<InvoiceStatusBadge status={liveStatus} />}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {!isPaid && (
            <button
              type="button"
              onClick={() => onRecordPayment(invoice)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <CreditCard className="h-3.5 w-3.5" />
              Record Payment
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              openEmailWithTemplate(
                isPaid ? 'receipt' : isOverdue ? 'overdue' : 'send',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
          >
            <Mail className="h-3.5 w-3.5 text-lavender-600" />
            {isPaid
              ? 'Email Payment Receipt'
              : isOverdue
                ? 'Email Overdue Reminder'
                : 'Email Invoice PDF'}
          </button>

          <button
            type="button"
            onClick={() =>
              void downloadInvoicePdf(invoice.id, invoice.invoiceNumber).catch(
                (err) => {
                  pushToast({
                    type: 'error',
                    title: 'PDF download failed',
                    description: err instanceof Error ? err.message : undefined,
                  });
                },
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </button>

          <Link
            href={`/orders?orderId=${invoice.orderId}`}
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
          >
            Order {invoice.orderNumber}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#ececf7] bg-[#fafafe] p-4">
          <div>
            <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
              Invoice Total
            </p>
            <p className="mt-1 text-base font-bold tabular-nums text-navy-900">
              {formatCurrency(invoice.total, currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
              Amount Paid
            </p>
            <p className="mt-1 text-base font-bold tabular-nums text-emerald-700">
              {formatCurrency(invoice.amountPaid, currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase text-[#8a8ba6]">
              Balance Due
            </p>
            <p
              className={`mt-1 text-base font-bold tabular-nums ${
                invoice.balanceDue > 0 ? 'text-rose-700' : 'text-navy-900'
              }`}
            >
              {formatCurrency(invoice.balanceDue, currency)}
            </p>
          </div>
        </div>

        {/* Line Items */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
            Billed Items
          </h3>
          <div className="overflow-hidden rounded-xl border border-[#e6e5f5]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f7f7fc] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-3.5 py-2.5">Product</th>
                  <th className="px-3.5 py-2.5 text-right">Qty</th>
                  <th className="px-3.5 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {invoice.lineItems.map((item) => (
                  <tr key={item.id} className="bg-white">
                    <td className="px-3.5 py-2.5">
                      <p className="font-medium text-navy-900">
                        {item.productName}
                      </p>
                      <p className="text-xs text-[#8a8ba6]">
                        {item.sku} · {formatCurrency(item.unitPrice, currency)} /{' '}
                        {item.unit}
                      </p>
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums text-[#52536b]">
                      {item.quantity}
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

        {/* Payment History */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
            Payment History ({invoice.payments.length})
          </h3>
          {invoice.payments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#dcdbf3] p-4 text-center text-sm text-[#8a8ba6]">
              No payments recorded against this invoice yet.
            </p>
          ) : (
            <div className="space-y-2">
              {invoice.payments.map((payment) => (
                <div
                  key={payment.id}
                  className="flex items-center justify-between rounded-xl border border-[#ececf7] bg-white px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-semibold text-navy-900">
                      {formatCurrency(payment.amount, currency)} ·{' '}
                      <span className="font-normal text-[#52536b]">
                        {payment.method}
                      </span>
                    </p>
                    <p className="text-xs text-[#8a8ba6]">
                      Ref: {payment.reference} · {formatDate(payment.date)} ·{' '}
                      {payment.recordedBy}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {invoice.notes && (
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
              Notes
            </h3>
            <p className="whitespace-pre-wrap rounded-xl border border-[#ececf7] bg-white p-3 text-sm text-[#52536b]">
              {invoice.notes}
            </p>
          </div>
        )}
      </div>
    </Drawer>
  );
}
