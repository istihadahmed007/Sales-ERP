'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PaymentTerms } from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { useErp } from '@/features/store/useErp';
import { addDaysISO, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';

function daysForTerms(terms: PaymentTerms): number {
  switch (terms) {
    case 'Due on Receipt':
      return 0;
    case 'Net 15':
      return 15;
    case 'Net 30':
      return 30;
    case 'Net 45':
      return 45;
    default:
      return 30;
  }
}

export function CreateInvoiceModal({
  open,
  onClose,
  initialOrderId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  initialOrderId?: string | null;
  onCreated?: (invoiceId: string) => void;
}) {
  const { db, currency, timezone, createInvoiceFromOrder, pushToast } =
    useErp();

  const invoiceableOrders = useMemo(() => {
    const invoicedOrderIds = new Set(db.invoices.map((inv) => inv.orderId));
    return db.orders
      .filter(
        (o) => o.status !== 'Cancelled' && !invoicedOrderIds.has(o.id),
      )
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  }, [db.orders, db.invoices]);

  const [orderId, setOrderId] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const today = todayISO(undefined, timezone);
    const chosenId =
      initialOrderId &&
      invoiceableOrders.some((o) => o.id === initialOrderId)
        ? initialOrderId
        : invoiceableOrders[0]?.id || '';
    const order = db.orders.find((o) => o.id === chosenId);
    const customer = order
      ? db.customers.find((c) => c.id === order.customerId)
      : undefined;
    const termDays = daysForTerms(
      customer?.paymentTerms ?? db.settings.defaultPaymentTerms,
    );

    setOrderId(chosenId);
    setIssueDate(today);
    setDueDate(addDaysISO(today, termDays));
    setNotes('');
    setError(null);
    setSaving(false);
  }, [
    open,
    initialOrderId,
    invoiceableOrders,
    db.orders,
    db.customers,
    db.settings.defaultPaymentTerms,
    timezone,
  ]);

  const selectedOrder = useMemo(
    () => db.orders.find((o) => o.id === orderId) ?? null,
    [db.orders, orderId],
  );

  const selectedCustomer = useMemo(
    () =>
      selectedOrder
        ? db.customers.find((c) => c.id === selectedOrder.customerId) ?? null
        : null,
    [db.customers, selectedOrder],
  );

  const handleOrderChange = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    const ord = db.orders.find((o) => o.id === nextOrderId);
    const cust = ord
      ? db.customers.find((c) => c.id === ord.customerId)
      : undefined;
    const termDays = daysForTerms(
      cust?.paymentTerms ?? db.settings.defaultPaymentTerms,
    );
    if (issueDate) {
      setDueDate(addDaysISO(issueDate, termDays));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId) {
      setError('Select an uninvoiced sales order.');
      return;
    }
    if (!issueDate || !dueDate) {
      setError('Issue date and due date are required.');
      return;
    }
    if (dueDate < issueDate) {
      setError('Due date cannot be earlier than issue date.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const result = await createInvoiceFromOrder({
        orderId,
        issueDate,
        dueDate,
        notes: notes.trim(),
      });
      if (!result.ok) {
        setError(result.error || 'Could not generate invoice.');
      } else {
        onClose();
        if (result.invoiceId && onCreated) {
          onCreated(result.invoiceId);
        }
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Invoice creation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generate Invoice from Order"
      subtitle="Creates an invoice matching the order totals and customer payment terms."
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl border border-[#dfdef0] bg-white px-4 py-2 text-sm font-medium text-[#4e4f68] hover:bg-lavender-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-invoice-form"
            disabled={saving || invoiceableOrders.length === 0}
            className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? 'Generating…' : 'Create Invoice'}
          </button>
        </>
      }
    >
      {invoiceableOrders.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          All non-cancelled orders already have invoices, or no sales orders
          exist yet.
        </div>
      ) : (
        <form id="create-invoice-form" onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Sales Order *
            </label>
            <select
              value={orderId}
              onChange={(e) => handleOrderChange(e.target.value)}
              className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            >
              {invoiceableOrders.map((o) => {
                const c = db.customers.find((cust) => cust.id === o.customerId);
                return (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {c?.companyName || c?.name || 'Customer'}{' '}
                    ({formatCurrency(o.total, currency)})
                  </option>
                );
              })}
            </select>
          </div>

          {selectedOrder && (
            <div className="rounded-xl border border-[#ececf7] bg-[#fafafe] p-3 text-xs text-[#52536b]">
              <div className="flex justify-between">
                <span>Customer:</span>
                <strong className="text-navy-900">
                  {selectedCustomer?.companyName || selectedCustomer?.name}
                </strong>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Terms:</span>
                <strong className="text-navy-900">
                  {selectedCustomer?.paymentTerms ||
                    db.settings.defaultPaymentTerms}
                </strong>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Invoice Total:</span>
                <strong className="text-navy-900">
                  {formatCurrency(selectedOrder.total, currency)}
                </strong>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Issue Date *
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Due Date *
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Remittance / Invoice Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Payment instructions, PO reference..."
              className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            />
          </div>
        </form>
      )}
    </Modal>
  );
}
