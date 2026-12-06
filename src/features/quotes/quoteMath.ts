import type { DocumentLineItem, Product, Quote } from '../../types/erp';
import { roundCurrency } from '../../utils/format';

export interface QuoteTotals {
  subtotal: number;
  discountAmount: number;
  taxableSubtotal: number;
  taxAmount: number;
  total: number;
}

export function calculateLineTotal(quantity: number, unitPrice: number): number {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  const safePrice = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  return roundCurrency(safeQty * safePrice);
}

export function calculateQuoteTotals(
  lineItems: Pick<DocumentLineItem, 'quantity' | 'unitPrice'>[],
  discountPercent: number,
  taxRate: number,
): QuoteTotals {
  const subtotal = roundCurrency(
    lineItems.reduce(
      (sum, item) => sum + calculateLineTotal(item.quantity, item.unitPrice),
      0,
    ),
  );
  const clampedDiscount = Math.min(100, Math.max(0, discountPercent || 0));
  const clampedTax = Math.min(100, Math.max(0, taxRate || 0));
  const discountAmount = roundCurrency(subtotal * (clampedDiscount / 100));
  const taxableSubtotal = roundCurrency(Math.max(0, subtotal - discountAmount));
  const taxAmount = roundCurrency(taxableSubtotal * (clampedTax / 100));
  const total = roundCurrency(taxableSubtotal + taxAmount);

  return {
    subtotal,
    discountAmount,
    taxableSubtotal,
    taxAmount,
    total,
  };
}

export interface QuoteValidationInput {
  customerId: string;
  quoteNumber: string;
  issueDate: string;
  expiryDate: string;
  discountPercent: number;
  taxRate: number;
  lineItems: Array<{
    productId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export function validateQuoteInput(
  input: QuoteValidationInput,
  existingQuotes: Quote[],
  editingQuoteId?: string,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.customerId.trim()) {
    errors.customerId = 'Select a customer for this quote.';
  }
  const trimmedNum = input.quoteNumber.trim();
  if (!trimmedNum) {
    errors.quoteNumber = 'Quote number is required.';
  } else {
    const duplicate = existingQuotes.some(
      (q) =>
        q.id !== editingQuoteId &&
        q.quoteNumber.toLowerCase() === trimmedNum.toLowerCase(),
    );
    if (duplicate) {
      errors.quoteNumber = `Quote number "${trimmedNum}" already exists.`;
    }
  }

  if (!input.issueDate) {
    errors.issueDate = 'Issue date is required.';
  }
  if (!input.expiryDate) {
    errors.expiryDate = 'Expiry date is required.';
  } else if (input.issueDate && input.expiryDate < input.issueDate) {
    errors.expiryDate = 'Expiry date cannot be earlier than the issue date.';
  }

  if (
    !Number.isFinite(input.discountPercent) ||
    input.discountPercent < 0 ||
    input.discountPercent > 100
  ) {
    errors.discountPercent = 'Discount must be between 0% and 100%.';
  }

  if (!Number.isFinite(input.taxRate) || input.taxRate < 0 || input.taxRate > 100) {
    errors.taxRate = 'Tax rate must be between 0% and 100%.';
  }

  if (input.lineItems.length === 0) {
    errors.lineItems = 'Add at least one product line item.';
  } else {
    for (let i = 0; i < input.lineItems.length; i += 1) {
      const item = input.lineItems[i];
      if (!item.productId) {
        errors[`line_${i}_product`] = 'Select a product.';
      }
      if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isInteger(item.quantity)) {
        errors[`line_${i}_qty`] = 'Quantity must be a whole number greater than 0.';
      }
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        errors[`line_${i}_price`] = 'Unit price cannot be negative.';
      }
    }
  }

  return errors;
}

export function getLineItemsStockWarnings(
  lineItems: Array<{ productId: string; quantity: number }>,
  products: Product[],
): Array<{ product: Product; requested: number; available: number }> {
  const requestedByProduct = new Map<string, number>();
  for (const item of lineItems) {
    if (!item.productId || item.quantity <= 0) continue;
    requestedByProduct.set(
      item.productId,
      (requestedByProduct.get(item.productId) ?? 0) + item.quantity,
    );
  }

  const warnings: Array<{ product: Product; requested: number; available: number }> = [];
  for (const [productId, requested] of requestedByProduct.entries()) {
    const product = products.find((p) => p.id === productId);
    if (product && requested > product.stockQuantity) {
      warnings.push({
        product,
        requested,
        available: product.stockQuantity,
      });
    }
  }
  return warnings;
}
