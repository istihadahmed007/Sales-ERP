import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Send } from 'lucide-react';
import { InvoiceStatusBadge } from '../../components/ui/Badge';
import { Drawer } from '../../components/ui/Drawer';
import { ConfirmDialog } from '../../components/ui/Modal';
import type { Invoice } from '../../types/erp';
import { formatDate, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { deriveInvoiceStatus } from './invoiceService';
import { RecordPaymentModal } from './RecordPaymentModal';
import { useErp } from '../store/useErp';

interface InvoiceDetailDrawerProps {
  invoice: Invoice | null;
  onClose: () => void;
}

export function InvoiceDetailDrawer({
  invoice,
  onClose,
}: InvoiceDetailDrawerProps) {
  const { db, issueDraftInvoice } = useErp();
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [confirmIssueOpen, setConfirmIssueOpen] = useState(false);

  if (!invoice) return null;

  const today = todayISO();
  const status = deriveInvoiceStatus(invoice, today);
  const customer = db.customers.find((c) => c.id === invoice.customerId);
  const customerName = customer
    ? customer.companyName || customer.name
    : 'Unknown Customer';

  return (
    <>
      <Drawer
        open={Boolean(invoice)}
        onClose={onClose}
        title={invoice.invoiceNumber}
        subtitle={`${customerName} • Order ${invoice.orderNumber}`}
      >
        <div className="space-y-5">
          {/* Status & Balance Card */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <InvoiceStatusBadge status={status} />
                <Link
                  to={`/orders?orderId=${invoice.orderId}`}
                  onClick={onClose}
                  className="font-mono text-xs font-medium text-lavender-700 hover:underline"
                >
                  {invoice.orderNumber}
                </Link>
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                Issued: {formatDate(invoice.issueDate)} • Due:{' '}
                <strong
                  className={
                    status === 'Overdue' ? 'text-rose-600' : 'text-navy-900'
                  }
                >
                  {formatDate(invoice.dueDate)}
                </strong>
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="text-xs text-slate-500">Balance Due</p>
              <p
                className={`text-xl font-semibold ${
                  invoice.balanceDue > 0 ? 'text-navy-900' : 'text-emerald-700'
                }`}
              >
                {formatCurrency(invoice.balanceDue)}
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {status === 'Draft' && (
              <button
                type="button"
                onClick={() => setConfirmIssueOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
              >
                <Send className="h-3.5 w-3.5" />
                Issue Invoice
              </button>
            )}

            {status !== 'Draft' && invoice.balanceDue > 0.005 && (
              <button
                type="button"
                onClick={() => setPayModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800"
              >
                <CreditCard className="h-3.5 w-3.5" />
                Record Payment
              </button>
            )}
          </div>

          {/* Line Items */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Invoiced Items ({invoice.lineItems.length})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-[#e8e7f5]">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-[#fafafe] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">SKU / Item</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Price</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoice.lineItems.map((li) => (
                    <tr key={li.id}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-navy-900">
                          {li.productName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {li.sku}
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

          {/* Financial Summary */}
          <div className="rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4 text-sm">
            <dl className="space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd>{formatCurrency(invoice.subtotal)}</dd>
              </div>
              {invoice.discountAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <dt>Discount</dt>
                  <dd>−{formatCurrency(invoice.discountAmount)}</dd>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <dt>Tax</dt>
                <dd>{formatCurrency(invoice.taxAmount)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#e8e7f5] pt-1.5 font-semibold text-navy-900">
                <dt>Invoice Total</dt>
                <dd>{formatCurrency(invoice.total)}</dd>
              </div>
              <div className="flex justify-between text-emerald-700">
                <dt>Amount Paid</dt>
                <dd>{formatCurrency(invoice.amountPaid)}</dd>
              </div>
              <div className="flex justify-between font-semibold text-navy-900">
                <dt>Balance Due</dt>
                <dd>{formatCurrency(invoice.balanceDue)}</dd>
              </div>
            </dl>
          </div>

          {/* Payment History */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Payment History ({invoice.payments.length})
            </h3>
            {invoice.payments.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#e8e7f5] p-4 text-center text-xs text-slate-500">
                No payments recorded on this invoice yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-[#e8e7f5]">
                {invoice.payments.map((pay) => (
                  <div
                    key={pay.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-medium text-navy-900">
                        {pay.method} •{' '}
                        <span className="font-mono">{pay.reference}</span>
                      </p>
                      <p className="text-slate-500">
                        {formatDate(pay.date)} • Recorded by {pay.recordedBy}
                        {pay.notes ? ` • ${pay.notes}` : ''}
                      </p>
                    </div>
                    <strong className="text-sm font-semibold text-emerald-700 tabular-nums">
                      {formatCurrency(pay.amount)}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Drawer>

      <RecordPaymentModal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        invoice={invoice}
      />

      <ConfirmDialog
        open={confirmIssueOpen}
        onClose={() => setConfirmIssueOpen(false)}
        onConfirm={() => issueDraftInvoice(invoice.id)}
        title="Issue draft invoice?"
        description={`Issue ${invoice.invoiceNumber} for ${formatCurrency(invoice.total)} (due ${formatDate(invoice.dueDate)})? It will become eligible for receivables tracking and payment recording.`}
        confirmLabel="Issue Invoice"
      />
    </>
  );
}
