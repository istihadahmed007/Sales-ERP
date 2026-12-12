'use client';

import { useEffect, useRef, useState } from 'react';
import {
  PAYMENT_METHODS,
  type Invoice,
  type PaymentMethod,
} from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { useErp } from '@/features/store/useErp';
import { todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { createId } from '@/utils/id';
import { validatePaymentInput } from './invoiceService';

export function RecordPaymentModal({
  open,
  onClose,
  invoice,
}: {
  open: boolean;
  onClose: () => void;
  invoice: Invoice | null;
}) {
  const { currency, timezone, recordInvoicePayment, pushToast } = useErp();

  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('ACH / Bank Transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const idempotencyKeyRef = useRef<string>('');
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !invoice) {
      initializedForRef.current = null;
      return;
    }
    if (initializedForRef.current === invoice.id) return;
    initializedForRef.current = invoice.id;
    idempotencyKeyRef.current = createId(`pay-${invoice.id.slice(0, 8)}`);
    setAmountInput(String(invoice.balanceDue));
    setDate(todayISO(undefined, timezone));
    setMethod('ACH / Bank Transfer');
    setReference('');
    setNotes('');
    setErrors({});
    setSaving(false);
  }, [open, invoice, timezone]);

  if (!invoice) return null;

  const amount = Number.parseFloat(amountInput);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number.isFinite(amount) ? amount : 0;
    const validation = validatePaymentInput(
      {
        amount: numericAmount,
        date,
        method,
        reference,
        notes,
      },
      invoice,
      currency,
    );
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    setSaving(true);
    try {
      const result = await recordInvoicePayment(invoice.id, {
        amount: numericAmount,
        date,
        method,
        reference: reference.trim(),
        notes: notes.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });
      if (!result.ok) {
        setErrors({ amount: result.error || 'Could not record payment.' });
      } else {
        onClose();
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Payment failed',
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
      title={`Record Payment — ${invoice.invoiceNumber}`}
      subtitle={`Remaining Balance: ${formatCurrency(invoice.balanceDue, currency)}`}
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
            form="record-payment-form"
            disabled={saving}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? 'Recording…' : 'Record Payment'}
          </button>
        </>
      }
    >
      <form id="record-payment-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Amount ({currency}) *
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              max={invoice.balanceDue}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm tabular-nums text-navy-900 focus:border-lavender-500 focus:outline-none"
            />
            {errors.amount && (
              <p className="mt-1 text-xs text-rose-600">{errors.amount}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Payment Date *
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            />
            {errors.date && (
              <p className="mt-1 text-xs text-rose-600">{errors.date}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Payment Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Reference / Transaction ID *
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="ACH-40912 / CHK-1082"
              className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            />
            {errors.reference && (
              <p className="mt-1 text-xs text-rose-600">{errors.reference}</p>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#52536b]">
            Notes
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Deposit account or reconciliation note..."
            className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          />
        </div>
      </form>
    </Modal>
  );
}
