import { useMemo, useState, type FormEvent } from 'react';
import { Modal } from '../../components/ui/Modal';
import {
  addDaysISO,
  getDueDaysForTerms,
  todayISO,
} from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { useErp } from '../store/useErp';

interface CreateInvoiceModalProps {
  open: boolean;
  onClose: () => void;
  defaultOrderId?: string | null;
  onCreated?: (invoiceId: string) => void;
}

export function CreateInvoiceModal({
  open,
  onClose,
  defaultOrderId,
  onCreated,
}: CreateInvoiceModalProps) {
  if (!open) return null;
  return (
    <CreateInvoiceContent
      key={defaultOrderId ?? 'create-invoice'}
      onClose={onClose}
      defaultOrderId={defaultOrderId}
      onCreated={onCreated}
    />
  );
}

function CreateInvoiceContent({
  onClose,
  defaultOrderId,
  onCreated,
}: {
  onClose: () => void;
  defaultOrderId?: string | null;
  onCreated?: (invoiceId: string) => void;
}) {
  const { db, createInvoiceFromOrder } = useErp();

  const eligibleOrders = useMemo(() => {
    const invoicedOrderIds = new Set(db.invoices.map((i) => i.orderId));
    return db.orders.filter(
      (o) => o.status !== 'Cancelled' && !invoicedOrderIds.has(o.id),
    );
  }, [db.invoices, db.orders]);

  const initialOrderId = defaultOrderId || eligibleOrders[0]?.id || '';
  const initialOrder = db.orders.find((o) => o.id === initialOrderId);
  const initialCustomer = initialOrder
    ? db.customers.find((c) => c.id === initialOrder.customerId)
    : undefined;
  const today = todayISO();

  const [orderId, setOrderId] = useState(initialOrderId);
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(
    addDaysISO(today, getDueDaysForTerms(initialCustomer?.paymentTerms ?? 'Net 30')),
  );
  const [initialStatus, setInitialStatus] = useState<'Unpaid' | 'Draft'>(
    'Unpaid',
  );
  const [notes, setNotes] = useState(
    initialCustomer
      ? `Terms: ${initialCustomer.paymentTerms}. Please remit with invoice number.`
      : '',
  );
  const [error, setError] = useState('');

  const handleOrderChange = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    const order = db.orders.find((o) => o.id === nextOrderId);
    const customer = order
      ? db.customers.find((c) => c.id === order.customerId)
      : undefined;
    const dueDays = getDueDaysForTerms(customer?.paymentTerms ?? 'Net 30');
    setDueDate(addDaysISO(issueDate, dueDays));
  };

  const selectedOrder = db.orders.find((o) => o.id === orderId);
  const selectedCustomer = selectedOrder
    ? db.customers.find((c) => c.id === selectedOrder.customerId)
    : undefined;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!orderId) {
      setError('Select an eligible sales order.');
      return;
    }
    if (!issueDate || !dueDate) {
      setError('Issue date and due date are required.');
      return;
    }
    if (dueDate < issueDate) {
      setError('Due date cannot be earlier than the issue date.');
      return;
    }

    const res = createInvoiceFromOrder({
      orderId,
      issueDate,
      dueDate,
      initialStatus,
      notes,
    });
    if (!res.ok) {
      setError(res.error ?? 'Could not create invoice.');
      return;
    }
    if (res.invoice) {
      onCreated?.(res.invoice.id);
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Create Invoice from Sales Order"
      subtitle="Bill an active, un-invoiced order using the customer's payment terms."
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-invoice-form"
            disabled={eligibleOrders.length === 0}
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-45"
          >
            Generate Invoice
          </button>
        </>
      }
    >
      {eligibleOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#deddf0] bg-[#fafafe] p-6 text-center text-sm text-slate-600">
          All active sales orders already have invoices. Create a new order or
          convert an accepted quote first.
        </div>
      ) : (
        <form
          id="create-invoice-form"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="inv-order"
            >
              Sales Order *
            </label>
            <select
              id="inv-order"
              value={orderId}
              onChange={(e) => handleOrderChange(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {eligibleOrders.map((o) => {
                const cust = db.customers.find((c) => c.id === o.customerId);
                return (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {cust?.companyName || cust?.name} (
                    {formatCurrency(o.total)})
                  </option>
                );
              })}
            </select>
          </div>

          {selectedOrder && (
            <div className="rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-3.5 text-xs text-slate-700">
              <div className="flex justify-between">
                <span>Customer:</span>
                <strong className="text-navy-900">
                  {selectedCustomer?.companyName || selectedCustomer?.name}
                </strong>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Payment Terms:</span>
                <span>{selectedCustomer?.paymentTerms ?? 'Net 30'}</span>
              </div>
              <div className="mt-1 flex justify-between text-sm">
                <span>Invoice Total:</span>
                <strong className="font-semibold text-navy-900 tabular-nums">
                  {formatCurrency(selectedOrder.total)}
                </strong>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                className="mb-1 block text-xs font-medium text-slate-700"
                htmlFor="inv-issue"
              >
                Issue Date *
              </label>
              <input
                id="inv-issue"
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label
                className="mb-1 block text-xs font-medium text-slate-700"
                htmlFor="inv-due"
              >
                Due Date *
              </label>
              <input
                id="inv-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="inv-status"
            >
              Initial Status
            </label>
            <select
              id="inv-status"
              value={initialStatus}
              onChange={(e) =>
                setInitialStatus(e.target.value as 'Unpaid' | 'Draft')
              }
              className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="Unpaid">Issue Immediately (Unpaid)</option>
              <option value="Draft">Save as Draft</option>
            </select>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="inv-notes"
            >
              Invoice Notes
            </label>
            <textarea
              id="inv-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          {error && <p className="text-xs text-rose-600">{error}</p>}
        </form>
      )}
    </Modal>
  );
}
