import { describe, expect, it } from 'vitest';
import { createSeedDatabase } from '../../data/seedData';
import { evaluateAutomationAlerts } from '../automation/automationEngine';
import {
  applyPaymentToInvoice,
  deriveInvoiceStatus,
  validatePaymentInput,
} from '../invoices/invoiceService';
import {
  applyOrderCancellationRestock,
  applyOrderInventoryAllocation,
  checkStockAvailability,
} from '../orders/orderService';
import {
  calculateQuoteTotals,
  validateQuoteInput,
} from '../quotes/quoteMath';
import {
  buildLeadConversionReport,
  buildOutstandingInvoicesReport,
  buildSalesByProductReport,
} from '../reports/reportCalculations';
import { buildCsvContent } from '../../utils/format';

describe('Quote Math & Validation', () => {
  it('computes subtotal, discount, tax, and grand total accurately', () => {
    const totals = calculateQuoteTotals(
      [
        { quantity: 10, unitPrice: 50 },
        { quantity: 4, unitPrice: 25.5 },
      ],
      10,
      8.25,
    );
    expect(totals.subtotal).toBe(602);
    expect(totals.discountAmount).toBe(60.2);
    expect(totals.taxableSubtotal).toBe(541.8);
    expect(totals.taxAmount).toBe(44.7);
    expect(totals.total).toBe(586.5);
  });

  it('flags invalid expiry dates, duplicate quote numbers, and bad line items', () => {
    const db = createSeedDatabase(new Date('2026-12-07T10:00:00Z'));
    const errors = validateQuoteInput(
      {
        customerId: '',
        quoteNumber: db.quotes[0].quoteNumber,
        issueDate: '2026-12-10',
        expiryDate: '2026-12-05',
        discountPercent: 120,
        taxRate: -1,
        lineItems: [{ productId: 'prod-1', quantity: 0, unitPrice: -5 }],
      },
      db.quotes,
    );

    expect(errors.customerId).toBeDefined();
    expect(errors.quoteNumber).toBeDefined();
    expect(errors.expiryDate).toBeDefined();
    expect(errors.discountPercent).toBeDefined();
    expect(errors.taxRate).toBeDefined();
    expect(errors.line_0_qty).toBeDefined();
    expect(errors.line_0_price).toBeDefined();
  });
});

describe('Inventory & Order Allocation', () => {
  it('aggregates duplicate SKUs across line items and blocks overselling', () => {
    const db = createSeedDatabase(new Date('2026-12-07T10:00:00Z'));
    // prod-2 has stockQuantity: 8
    const check = checkStockAvailability(
      [
        {
          productId: 'prod-2',
          sku: 'PKG-104',
          productName: 'Stretch Wrap',
          unit: 'Case',
          quantity: 5,
        },
        {
          productId: 'prod-2',
          sku: 'PKG-104',
          productName: 'Stretch Wrap',
          unit: 'Case',
          quantity: 5,
        },
      ],
      db.products,
    );

    expect(check.ok).toBe(false);
    expect(check.conflicts).toHaveLength(1);
    expect(check.conflicts[0].requested).toBe(10);
    expect(check.conflicts[0].available).toBe(8);
    expect(check.conflicts[0].shortage).toBe(2);
  });

  it('deducts stock on order allocation and restores on cancellation', () => {
    const db = createSeedDatabase(new Date('2026-12-07T10:00:00Z'));
    const prod1Before = db.products.find((p) => p.id === 'prod-1')!;
    const mockOrder = {
      id: 'ord-test',
      orderNumber: 'SO-2026-9999',
      lineItems: [
        {
          id: 'li-1',
          productId: 'prod-1',
          sku: prod1Before.sku,
          productName: prod1Before.name,
          unit: prod1Before.unit,
          quantity: 15,
          unitPrice: prod1Before.unitPrice,
          lineTotal: 15 * prod1Before.unitPrice,
        },
      ],
    };

    const alloc = applyOrderInventoryAllocation(
      mockOrder,
      db.products,
      'Maya Lin',
    );
    const prod1AfterAlloc = alloc.updatedProducts.find((p) => p.id === 'prod-1')!;
    expect(prod1AfterAlloc.stockQuantity).toBe(prod1Before.stockQuantity - 15);
    expect(alloc.adjustments[0].quantityChange).toBe(-15);

    const restock = applyOrderCancellationRestock(
      mockOrder,
      alloc.updatedProducts,
      'Maya Lin',
    );
    const prod1Restored = restock.updatedProducts.find((p) => p.id === 'prod-1')!;
    expect(prod1Restored.stockQuantity).toBe(prod1Before.stockQuantity);
    expect(restock.adjustments[0].quantityChange).toBe(15);
  });
});

describe('Invoices & Payments', () => {
  it('derives Overdue, Partially Paid, and Paid states properly', () => {
    const refToday = '2026-12-07';
    expect(
      deriveInvoiceStatus(
        {
          status: 'Unpaid',
          dueDate: '2026-12-01',
          amountPaid: 0,
          balanceDue: 500,
          total: 500,
        },
        refToday,
      ),
    ).toBe('Overdue');

    expect(
      deriveInvoiceStatus(
        {
          status: 'Draft',
          dueDate: '2026-12-01',
          amountPaid: 0,
          balanceDue: 500,
          total: 500,
        },
        refToday,
      ),
    ).toBe('Draft');
  });

  it('validates payment bounds and transitions invoice to Partially Paid then Paid', () => {
    const db = createSeedDatabase(new Date('2026-12-07T10:00:00Z'));
    const unpaidInv = db.invoices.find((i) => i.id === 'inv-6')!;
    const badErrors = validatePaymentInput(
      {
        amount: unpaidInv.balanceDue + 50,
        date: '2026-12-07',
        method: 'Check',
        reference: '',
      },
      unpaidInv.balanceDue,
    );
    expect(badErrors.amount).toBeDefined();
    expect(badErrors.reference).toBeDefined();

    const partial = applyPaymentToInvoice(
      unpaidInv,
      {
        amount: 100,
        date: '2026-12-07',
        method: 'Check',
        reference: 'CHK-100',
      },
      'Elena Vance',
      '2026-12-07',
    );
    expect(partial.updatedInvoice.status).toBe('Partially Paid');
    expect(partial.orderPaymentStatus).toBe('Partially Paid');

    const full = applyPaymentToInvoice(
      partial.updatedInvoice,
      {
        amount: partial.updatedInvoice.balanceDue,
        date: '2026-12-07',
        method: 'ACH / Bank Transfer',
        reference: 'ACH-200',
      },
      'Elena Vance',
      '2026-12-07',
    );
    expect(full.updatedInvoice.status).toBe('Paid');
    expect(full.updatedInvoice.balanceDue).toBe(0);
    expect(full.orderPaymentStatus).toBe('Paid');
  });
});

describe('Automation Rules & Reports', () => {
  it('evaluates all 6 in-app automation rules against seeded database', () => {
    const refDate = new Date('2026-12-07T10:00:00Z');
    const db = createSeedDatabase(refDate);
    const alerts = evaluateAutomationAlerts(db, refDate);

    const ruleIds = new Set(alerts.map((a) => a.ruleId));
    expect(ruleIds.has('overdue_followup')).toBe(true);
    expect(ruleIds.has('stalled_opportunity')).toBe(true);
    expect(ruleIds.has('rep_due_today')).toBe(true);
    expect(ruleIds.has('quote_discount_threshold')).toBe(true);
    expect(ruleIds.has('low_stock')).toBe(true);
    expect(ruleIds.has('customer_reorder_reminder')).toBe(true);
  });

  it('respects configurable discount threshold in automation rules', () => {
    const refDate = new Date('2026-12-07T10:00:00Z');
    const db = createSeedDatabase(refDate);
    db.settings.automation.quoteDiscountThresholdPercent = 25;
    const alerts = evaluateAutomationAlerts(db, refDate);
    expect(
      alerts.filter((a) => a.ruleId === 'quote_discount_threshold'),
    ).toHaveLength(0);
  });

  it('generates accurate reports and escapes CSV cells properly', () => {
    const refDate = new Date('2026-12-07T10:00:00Z');
    const db = createSeedDatabase(refDate);
    const filter = { fromDate: '', toDate: '', rep: 'ALL' };

    const productReport = buildSalesByProductReport(
      db.orders,
      db.products,
      filter,
    );
    expect(productReport.length).toBeGreaterThan(0);

    const leadReport = buildLeadConversionReport(db.leads, filter);
    expect(leadReport.totalLeads).toBeGreaterThan(0);

    const outstanding = buildOutstandingInvoicesReport(
      db.invoices,
      db.customers,
      db.orders,
      filter,
      '2026-12-07',
    );
    expect(outstanding.some((r) => r.status === 'Overdue')).toBe(true);

    const csv = buildCsvContent(
      ['Company', 'Note'],
      [['Harbor, Inc.', 'Said "Urgent"']],
    );
    expect(csv).toBe('Company,Note\r\n"Harbor, Inc.","Said ""Urgent"""');
  });
});
