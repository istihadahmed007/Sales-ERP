import type {
  Invoice,
  InvoiceStatus,
  PaymentMethod,
  PaymentStatus,
} from '@salesflow/shared-types';
import { isDateBefore, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';

export function deriveInvoiceStatus(
  invoice: Pick<
    Invoice,
    'status' | 'dueDate' | 'total' | 'amountPaid' | 'balanceDue'
  >,
  referenceTodayISO: string = todayISO(),
): InvoiceStatus {
  if (invoice.status === 'Draft') return 'Draft';
  if (
    invoice.balanceDue <= 0.009 ||
    invoice.amountPaid >= invoice.total - 0.009
  ) {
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
  invoice: Pick<Invoice, 'total' | 'amountPaid' | 'balanceDue'>,
): PaymentStatus {
  if (
    invoice.balanceDue <= 0.009 ||
    invoice.amountPaid >= invoice.total - 0.009
  ) {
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
  notes: string;
}

export function validatePaymentInput(
  input: PaymentInput,
  invoice: Pick<Invoice, 'balanceDue'>,
  currency: string = 'USD',
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    errors.amount = 'Payment amount must be greater than zero.';
  } else if (input.amount > invoice.balanceDue + 0.009) {
    errors.amount = `Payment cannot exceed remaining balance (${formatCurrency(invoice.balanceDue, currency)}).`;
  }
  if (!input.date) errors.date = 'Payment date is required.';
  if (!input.reference.trim()) {
    errors.reference = 'Enter a check, wire, ACH, or reference ID.';
  }
  return errors;
}
