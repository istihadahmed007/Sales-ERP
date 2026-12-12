import type {
  DocumentLineItem,
  InvoiceStatus,
  PaymentStatus,
} from '@salesflow/shared-types';
import { roundCurrency } from '../../common/utils/normalization.util';

export interface QuoteTotals {
  subtotal: number;
  discountAmount: number;
  taxableSubtotal: number;
  taxAmount: number;
  total: number;
}

export function calculateLineTotal(
  quantity: number,
  unitPrice: number,
  currency: string = 'USD',
): number {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  const safePrice = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  return roundCurrency(safeQty * safePrice, currency);
}

export function calculateDocumentTotals(
  lineItems: Pick<DocumentLineItem, 'quantity' | 'unitPrice'>[],
  discountPercent: number,
  taxRate: number,
  currency: string = 'USD',
): QuoteTotals {
  const subtotal = roundCurrency(
    lineItems.reduce(
      (sum, item) => sum + calculateLineTotal(item.quantity, item.unitPrice, currency),
      0,
    ),
    currency,
  );
  const clampedDiscount = Math.min(100, Math.max(0, discountPercent || 0));
  const clampedTax = Math.min(100, Math.max(0, taxRate || 0));
  const discountAmount = roundCurrency(subtotal * (clampedDiscount / 100), currency);
  const taxableSubtotal = roundCurrency(Math.max(0, subtotal - discountAmount), currency);
  const taxAmount = roundCurrency(taxableSubtotal * (clampedTax / 100), currency);
  const total = roundCurrency(taxableSubtotal + taxAmount, currency);

  return {
    subtotal,
    discountAmount,
    taxableSubtotal,
    taxAmount,
    total,
  };
}

export function deriveInvoiceStatus(
  invoice: {
    status: string;
    dueDate: string;
    total: number;
    amountPaid: number;
    balanceDue: number;
  },
  referenceTodayISO: string,
): InvoiceStatus {
  if (invoice.status === 'Draft') return 'Draft';
  if (invoice.balanceDue <= 0.009 || invoice.amountPaid >= invoice.total - 0.009) {
    return 'Paid';
  }
  if (invoice.dueDate && invoice.dueDate < referenceTodayISO) {
    return 'Overdue';
  }
  if (invoice.amountPaid > 0) {
    return 'Partially Paid';
  }
  return 'Unpaid';
}

export function deriveOrderPaymentStatus(invoice: {
  total: number;
  amountPaid: number;
  balanceDue: number;
}): PaymentStatus {
  if (invoice.balanceDue <= 0.009 || invoice.amountPaid >= invoice.total - 0.009) {
    return 'Paid';
  }
  if (invoice.amountPaid > 0) {
    return 'Partially Paid';
  }
  return 'Unpaid';
}

export interface StockConflict {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  requested: number;
  available: number;
  shortage: number;
}

export function aggregateProductQuantities(
  lineItems: Array<{ productId: string; quantity: number }>,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of lineItems) {
    map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
  }
  return map;
}
