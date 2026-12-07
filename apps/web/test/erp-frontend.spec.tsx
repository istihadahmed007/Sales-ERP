import * as jestDomMatchers from '@testing-library/jest-dom/matchers';
import { cleanup, render, screen } from '@testing-library/react';
import type {
  ErpWorkspaceSnapshot,
  Lead,
  Product,
  Quote,
} from '@salesflow/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

declare module '@vitest/expect' {
  interface Matchers<T = any> {
    toBeInTheDocument(): void;
  }
}

expect.extend(jestDomMatchers);
afterEach(() => {
  cleanup();
});
import { EmptyState } from '@/components/ui/EmptyState';
import { evaluateAutomationAlerts } from '@/features/automation/automationEngine';
import {
  deriveInvoiceStatus,
  validatePaymentInput,
} from '@/features/invoices/invoiceService';
import {
  checkStockAvailability,
} from '@/features/orders/orderService';
import { StockConflictModal } from '@/features/orders/StockConflictModal';
import {
  calculateQuoteTotals,
  validateQuoteInput,
} from '@/features/quotes/quoteMath';
import { buildSalesByProductReport } from '@/features/reports/reportCalculations';
import {
  inspectAndBackupLegacyLocalStorage,
  LEGACY_BACKUP_KEY,
  LEGACY_STORAGE_KEY,
  markLegacyMigrationComplete,
} from '@/lib/legacy-migration';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('Safe Legacy LocalStorage Migration', () => {
  it('backs up raw storage untouched, strips identifiable Northstar demo records, and preserves user records', () => {
    const storage = createMemoryStorage();
    const legacySnapshot = {
      customers: [
        {
          id: 'cust-1',
          companyName: 'FreshCart Regional Grocers',
          name: 'Demo Contact',
          email: 'buyer@northstarwholesale.example',
        },
        {
          id: 'cust-real-101',
          companyName: 'Bengal Export Partners',
          name: 'Tariqul Islam',
          email: 'tariq@bengalexport.com',
        },
      ],
      leads: [
        {
          id: 'lead-1',
          company: 'Harbor Bistro Group',
          name: 'Seed Lead',
          email: 'demo@northstarwholesale.example',
        },
        {
          id: 'lead-user-88',
          company: 'Chittagong Marine Supply',
          name: 'Kamal Uddin',
          email: 'kamal@marine.example',
        },
      ],
      products: [
        { id: 'prod-1', sku: 'PKG-101', name: 'Seeded Corrugated Box' },
        { id: 'prod-custom-9', sku: 'MTR-900', name: 'Solar Pump Controller' },
      ],
    };

    const raw = JSON.stringify(legacySnapshot);
    storage.setItem(LEGACY_STORAGE_KEY, raw);

    const filtered = inspectAndBackupLegacyLocalStorage(storage);
    expect(filtered).not.toBeNull();
    expect(storage.getItem(LEGACY_BACKUP_KEY)).toBe(raw);
    expect(filtered?.discardedSeededCount).toBe(3);
    expect(filtered?.customers).toHaveLength(1);
    expect(filtered?.customers[0]?.companyName).toBe('Bengal Export Partners');
    expect(filtered?.leads).toHaveLength(1);
    expect(filtered?.leads[0]?.company).toBe('Chittagong Marine Supply');
    expect(filtered?.products).toHaveLength(1);
    expect(filtered?.products[0]?.sku).toBe('MTR-900');

    markLegacyMigrationComplete('imported', storage);
    expect(inspectAndBackupLegacyLocalStorage(storage)).toBeNull();
  });
});

describe('Quotes, Orders Stock Check, Invoices & Reports Logic', () => {
  it('validates quotes and prevents duplicate quote numbers or backwards expiry dates', () => {
    const existing: Quote[] = [
      {
        id: 'q-1',
        quoteNumber: 'QT-2026-0001',
        customerId: 'c-1',
        leadId: null,
        owner: 'Admin',
        issueDate: '2026-12-01',
        expiryDate: '2026-12-15',
        status: 'Sent',
        lineItems: [],
        subtotal: 100,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        total: 100,
        notes: '',
        convertedOrderId: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const totals = calculateQuoteTotals(
      [{ quantity: 4, unitPrice: 50 }],
      20,
      10,
    );
    expect(totals.total).toBe(176);

    const errors = validateQuoteInput(
      {
        customerId: 'c-1',
        quoteNumber: 'qt-2026-0001',
        issueDate: '2026-12-10',
        expiryDate: '2026-12-05',
        discountPercent: 0,
        taxRate: 10,
        lineItems: [{ productId: 'p-1', quantity: 2, unitPrice: 50 }],
      },
      existing,
    );
    expect(errors.quoteNumber).toContain('already exists');
    expect(errors.expiryDate).toContain('cannot be earlier');
  });

  it('aggregates stock demand across multiple line items and reports shortages accurately', () => {
    const products: Product[] = [
      {
        id: 'p-1',
        sku: 'CAB-10',
        name: 'Cat6 Shielded Cable',
        category: 'Cables',
        unit: 'roll',
        unitPrice: 85,
        cost: 50,
        stockQuantity: 10,
        reorderLevel: 4,
        active: true,
        updatedAt: '2026-12-07T00:00:00Z',
      },
    ];

    const check = checkStockAvailability(
      [
        {
          productId: 'p-1',
          sku: 'CAB-10',
          productName: 'Cat6 Shielded Cable',
          unit: 'roll',
          quantity: 7,
        },
        {
          productId: 'p-1',
          sku: 'CAB-10',
          productName: 'Cat6 Shielded Cable',
          unit: 'roll',
          quantity: 5,
        },
      ],
      products,
    );
    expect(check.ok).toBe(false);
    expect(check.conflicts[0]?.requested).toBe(12);
    expect(check.conflicts[0]?.shortage).toBe(2);
  });

  it('derives invoice overdue status and validates overpayments using company currency', () => {
    expect(
      deriveInvoiceStatus(
        {
          status: 'Unpaid',
          dueDate: '2026-12-01',
          total: 250,
          amountPaid: 0,
          balanceDue: 250,
        },
        '2026-12-07',
      ),
    ).toBe('Overdue');

    const payErrors = validatePaymentInput(
      {
        amount: 300,
        date: '2026-12-07',
        method: 'Wire Transfer',
        reference: 'WT-99',
        notes: '',
      },
      { balanceDue: 250 },
      'BDT',
    );
    expect(payErrors.amount).toContain('BDT');
  });

  it('computes automation alerts and sales reports without demo data dependencies', () => {
    const snapshot: ErpWorkspaceSnapshot = {
      settings: {
        companyId: 'comp-1',
        companyName: 'Real Ops Co',
        legalName: 'Real Ops Co',
        taxId: '',
        companyAddress: '',
        companyPhone: '',
        companyEmail: 'ops@realops.example',
        currency: 'USD',
        timezone: 'UTC',
        defaultTaxRate: 5,
        defaultPaymentTerms: 'Net 30',
        reps: ['Nadia'],
        teamMembers: [],
        currentUser: 'Nadia',
        currentUserRole: 'Owner',
        automation: {
          autoSendCustomerEmailsApproved: false,
          approvedAt: null,
          enableNewLeadNotification: true,
          newLeadAutoEmail: false,
          enableOverdueFollowUpAlert: true,
          enableStalledOpportunityAlert: true,
          stalledOpportunityDays: 7,
          enableRepDueTodayNotify: true,
          followUpAutoEmail: false,
          enableQuoteFollowUpAlert: true,
          quoteFollowUpDays: 3,
          quoteFollowUpAutoEmail: false,
          enableHighDiscountManagerAlert: true,
          quoteDiscountThresholdPercent: 15,
          enableLowStockAlert: true,
          enableCustomerReorderReminder: true,
          customerReorderReminderDays: 30,
          reorderAutoEmail: false,
          enableInvoiceDueReminder: true,
          invoiceDueSoonDays: 3,
          enableOverdueInvoiceNotification: true,
          invoiceOverdueAutoEmail: false,
          enablePaymentConfirmation: true,
          paymentConfirmationAutoEmail: false,
        },
      },
      contacts: [],
      leads: [
        {
          id: 'lead-1',
          name: 'Farhan',
          company: 'Prime Retail',
          email: 'farhan@primeretail.example',
          phone: '',
          source: 'Inbound Web',
          owner: 'Nadia',
          estimatedValue: 2400,
          expectedCloseDate: '2026-12-20',
          status: 'Qualified',
          notes: '',
          nextFollowUp: '2026-12-01',
          customerId: null,
          archived: false,
          marketingOptIn: true,
          unsubscribedAt: null,
          lastActivityAt: '2026-11-20T00:00:00Z',
          createdAt: '2026-11-20T00:00:00Z',
          updatedAt: '2026-11-20T00:00:00Z',
        } as Lead,
      ],
      followUps: [],
      customers: [],
      products: [
        {
          id: 'p-1',
          sku: 'SKU-LOW',
          name: 'Packaging Tape',
          category: 'Shipping',
          unit: 'case',
          unitPrice: 40,
          cost: 20,
          stockQuantity: 2,
          reorderLevel: 5,
          active: true,
          updatedAt: '2026-12-07T00:00:00Z',
        },
      ],
      stockAdjustments: [],
      quotes: [],
      orders: [
        {
          id: 'ord-1',
          orderNumber: 'SO-2026-0001',
          customerId: 'c-1',
          quoteId: null,
          quoteNumber: null,
          owner: 'Nadia',
          orderDate: '2026-12-05',
          status: 'Confirmed',
          paymentStatus: 'Unpaid',
          deliveryStatus: 'Not Shipped',
          lineItems: [
            {
              id: 'li-1',
              productId: 'p-1',
              sku: 'SKU-LOW',
              productName: 'Packaging Tape',
              unit: 'case',
              quantity: 5,
              unitPrice: 40,
              lineTotal: 200,
            },
          ],
          subtotal: 200,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 0,
          taxAmount: 0,
          total: 200,
          notes: '',
          createdAt: '2026-12-05T00:00:00Z',
          updatedAt: '2026-12-05T00:00:00Z',
        },
      ],
      invoices: [],
      activities: [],
      emailTemplates: [],
      recentEmails: [],
      automationLogs: [],
    };

    const alerts = evaluateAutomationAlerts(
      snapshot,
      new Date('2026-12-07T12:00:00Z'),
    );
    expect(alerts.some((a) => a.ruleId === 'low_stock')).toBe(true);
    expect(alerts.some((a) => a.ruleId === 'overdue_followup')).toBe(true);

    const salesReport = buildSalesByProductReport(
      snapshot.orders,
      snapshot.products,
      { fromDate: '', toDate: '', rep: 'ALL' },
    );
    expect(salesReport).toHaveLength(1);
    expect(salesReport[0]?.unitsSold).toBe(5);
    expect(salesReport[0]?.grossProfit).toBe(100);
  });
});

describe('Clean Empty States & Stock Conflict UI Rendering', () => {
  it('renders professional empty state without any fictional Northstar defaults', () => {
    render(
      <EmptyState
        icon={<span data-testid="empty-icon">Box</span>}
        title="No products configured"
        description="Add real SKUs to start tracking inventory."
      />,
    );

    expect(screen.getByText('No products configured')).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase()).not.toContain('northstar');
  });

  it('renders StockConflictModal shortage breakdown', () => {
    render(
      <StockConflictModal
        open
        onClose={() => undefined}
        conflicts={[
          {
            productId: 'p-1',
            sku: 'VALVE-9',
            productName: 'Control Valve',
            unit: 'unit',
            requested: 12,
            available: 5,
            shortage: 7,
          },
        ]}
      />,
    );

    expect(
      screen.getByText('Insufficient Inventory to Confirm Order'),
    ).toBeInTheDocument();
    expect(screen.getByText('VALVE-9')).toBeInTheDocument();
    expect(screen.getByText('-7 unit')).toBeInTheDocument();
  });
});
