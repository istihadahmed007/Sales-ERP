import { useState, type FormEvent } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import {
  PAYMENT_METHODS,
  type Invoice,
  type PaymentMethod,
} from '../../types/erp';
import { todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { validatePaymentInput } from './invoiceService';
import { useErp } from '../store/useErp';

interface RecordPaymentModalProps {
  open: boolean;
  onClose: () => void;
  invoice: Invoice | null;
}

export function RecordPaymentModal({
  open,
  onClose,
  invoice,
}: RecordPaymentModalProps) {
  if (!open || !invoice) return null;
  return (
    <RecordPaymentContent
      key={`${invoice.id}-${invoice.balanceDue}`}
      onClose={onClose}
      invoice={invoice}
    />
  );
}

function RecordPaymentContent({
  onClose,
  invoice,
}: {
  onClose: () => void;
  invoice: Invoice;
}) {
  const { recordInvoicePayment } = useErp();

  const [amount, setAmount] = useState(invoice.balanceDue.toFixed(2));
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<PaymentMethod>('ACH / Bank Transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amount);
    const input = {
      amount: parsedAmount,
      date,
      method,
      reference,
      notes,
    };
    const nextErrors = validatePaymentInput(input, invoice.balanceDue);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    const res = recordInvoicePayment(invoice.id, input);
    if (!res.ok) {
      setErrors({ amount: res.error ?? 'Could not record payment.' });
      return;
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Record Payment — ${invoice.invoiceNumber}`}
      subtitle="Ledger tracking only — no live payment processor is connected."
      size="sm"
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
            form="record-payment-form"
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            Record Payment
          </button>
        </>
      }
    >
      <form id="record-payment-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg border border-[#e8e7f5] bg-[#fafafe] p-3 text-xs text-slate-600">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <span>
            Offline ledger entry only. No real bank transfer or card charge is
            initiated.
          </span>
        </div>

        <div className="rounded-lg border border-[#e8e7f5] p-3 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Invoice Total:</span>
            <span className="tabular-nums">{formatCurrency(invoice.total)}</span>
          </div>
          <div className="mt-1 flex justify-between text-slate-600">
            <span>Paid to Date:</span>
            <span className="tabular-nums">
              {formatCurrency(invoice.amountPaid)}
            </span>
          </div>
          <div className="mt-1.5 flex justify-between border-t border-slate-100 pt-1.5 text-sm font-semibold text-navy-900">
            <span>Remaining Balance:</span>
            <span className="tabular-nums">
              {formatCurrency(invoice.balanceDue)}
            </span>
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              className="block text-xs font-medium text-slate-700"
              htmlFor="pay-amount"
            >
              Payment Amount ($) *
            </label>
            <button
              type="button"
              onClick={() => setAmount(invoice.balanceDue.toFixed(2))}
              className="text-xs font-medium text-lavender-700 hover:underline"
            >
              Pay full balance
            </button>
          </div>
          <input
            id="pay-amount"
            type="number"
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
          />
          {errors.amount && (
            <p className="mt-1 text-xs text-rose-600">{errors.amount}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="pay-date"
            >
              Payment Date *
            </label>
            <input
              id="pay-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.date && (
              <p className="mt-1 text-xs text-rose-600">{errors.date}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="pay-method"
            >
              Method *
            </label>
            <select
              id="pay-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="pay-ref"
          >
            Reference Number *
          </label>
          <input
            id="pay-ref"
            type="text"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="e.g. ACH-991042 or Check #5108"
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
          {errors.reference && (
            <p className="mt-1 text-xs text-rose-600">{errors.reference}</p>
          )}
        </div>

        <div>
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="pay-notes"
          >
            Notes (Optional)
          </label>
          <input
            id="pay-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Remittance note..."
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>
      </form>
    </Modal>
  );
}
