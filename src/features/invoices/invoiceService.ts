import type {
  Invoice,
  InvoiceStatus,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
} from '../../types/erp';
import { isDateBefore, todayISO } from '../../utils/date';
import { roundCurrency } from '../../utils/format';
import { createId } from '../../utils/id';

export function deriveInvoiceStatus(
  invoice: Pick<Invoice, 'status' | 'dueDate' | 'amountPaid' | 'balanceDue' | 'total'>,
  referenceTodayISO: string = todayISO(),
): InvoiceStatus {
  if (invoice.status === 'Draft') {
    return 'Draft';
  }
  if (invoice.balanceDue <= 0.005 || invoice.amountPaid >= invoice.total - 0.005) {
    return 'Paid';
  }
  if (isDateBefore(invoice.dueDate, referenceTodayISO)) {
    return 'Overdue';
  }
  if (invoice.amountPaid > 0) {
    return 'Partially Paid';
  }
  return 'Unpaid';
}

export function deriveOrderPaymentStatusFromInvoice(
  invoice: Pick<Invoice, 'amountPaid' | 'balanceDue' | 'total'>,
): PaymentStatus {
  if (invoice.balanceDue <= 0.005 || invoice.amountPaid >= invoice.total - 0.005) {
    return 'Paid';
  }
  if (invoice.amountPaid > 0) {
    return 'Partially Paid';
  }
  return 'Unpaid';
}

export interface PaymentInput {
  amount: number;
  date: string;
  method: PaymentMethod;
  reference: string;
  notes?: string;
}

export function validatePaymentInput(
  input: PaymentInput,
  balanceDue: number,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    errors.amount = 'Payment amount must be greater than $0.00.';
  } else if (input.amount > roundCurrency(balanceDue) + 0.005) {
    errors.amount = `Payment cannot exceed the outstanding balance ($${balanceDue.toFixed(2)}).`;
  }

  if (!input.date) {
    errors.date = 'Payment date is required.';
  }
  if (!input.reference.trim()) {
    errors.reference = 'Enter a payment reference (e.g. Check #, ACH trace, or wire ref).';
  }
  return errors;
}

export function applyPaymentToInvoice(
  invoice: Invoice,
  input: PaymentInput,
  actor: string,
  referenceTodayISO: string = todayISO(),
): { updatedInvoice: Invoice; orderPaymentStatus: PaymentStatus; payment: PaymentRecord } {
  const now = new Date().toISOString();
  const cleanAmount = roundCurrency(input.amount);
  const payment: PaymentRecord = {
    id: createId('pay'),
    invoiceId: invoice.id,
    amount: cleanAmount,
    date: input.date,
    method: input.method,
    reference: input.reference.trim(),
    notes: (input.notes ?? '').trim(),
    recordedBy: actor,
    createdAt: now,
  };

  const newAmountPaid = roundCurrency(
    Math.min(invoice.total, invoice.amountPaid + cleanAmount),
  );
  const newBalanceDue = roundCurrency(Math.max(0, invoice.total - newAmountPaid));

  const draftNext: Invoice = {
    ...invoice,
    amountPaid: newAmountPaid,
    balanceDue: newBalanceDue,
    payments: [...invoice.payments, payment],
    status: invoice.status === 'Draft' ? 'Unpaid' : invoice.status,
    updatedAt: now,
  };

  const finalStatus = deriveInvoiceStatus(draftNext, referenceTodayISO);
  const updatedInvoice: Invoice = {
    ...draftNext,
    status: finalStatus,
  };

  return {
    updatedInvoice,
    orderPaymentStatus: deriveOrderPaymentStatusFromInvoice(updatedInvoice),
    payment,
  };
}
