import * as jestDomMatchers from '@testing-library/jest-dom/matchers';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sanitizeRedirectPath } from '@/lib/supabase/auth-redirect';

declare module '@vitest/expect' {
  interface Matchers<T = any> {
    toBeInTheDocument(): void;
    toHaveTextContent(expected: string | RegExp): void;
  }
}

expect.extend(jestDomMatchers);

let authStateCallback:
  | ((event: AuthChangeEvent, session: Session | null) => void)
  | null = null;
const signOutMock = vi.fn().mockResolvedValue({ error: null });
const refreshSessionMock = vi.fn().mockResolvedValue({
  data: { session: null },
  error: null,
});

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfiguredInBrowser: () => true,
  createClient: () => ({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: (
        cb: (event: AuthChangeEvent, session: Session | null) => void,
      ) => {
        authStateCallback = cb;
        return {
          data: {
            subscription: {
              unsubscribe: vi.fn(),
            },
          },
        };
      },
      refreshSession: refreshSessionMock,
      signOut: signOutMock,
    },
  }),
}));

import { ErpProvider } from '@/features/store/ErpContext';
import { useErp } from '@/features/store/useErp';

function WorkspaceProbe() {
  const erp = useErp();
  const status = erp.loading
    ? 'loading'
    : !erp.accessToken
      ? 'unauthenticated'
      : erp.bootstrap?.needsOnboarding
        ? 'onboarding'
        : 'ready';
  return (
    <div>
      <div data-testid="auth-status">{status}</div>
      <div data-testid="company-id">{erp.activeCompanyId ?? 'none'}</div>
      <div data-testid="company-name">{erp.db.settings.companyName || 'empty'}</div>
      <div data-testid="customer-count">{erp.db.customers.length}</div>
      <button
        type="button"
        onClick={() => {
          void erp.switchCompany('comp-bad').catch(() => undefined);
        }}
      >
        Switch Bad
      </button>
      <button
        type="button"
        onClick={() => {
          void erp.signOut();
        }}
      >
        Logout
      </button>
    </div>
  );
}

describe('Auth Redirect Sanitization', () => {
  it('blocks open redirects, protocol URLs, backslashes, and login redirect loops', () => {
    expect(sanitizeRedirectPath('//evil.example/steal')).toBe('/');
    expect(sanitizeRedirectPath('https://evil.example/steal')).toBe('/');
    expect(sanitizeRedirectPath('/\\evil.example')).toBe('/');
    expect(sanitizeRedirectPath('/login')).toBe('/');
    expect(sanitizeRedirectPath('/login?next=/orders')).toBe('/');
    expect(sanitizeRedirectPath('/auth/callback?code=123')).toBe('/');
    expect(sanitizeRedirectPath(null)).toBe('/');
  });

  it('preserves valid relative application paths with query strings', () => {
    expect(sanitizeRedirectPath('/orders?orderId=ord-42')).toBe(
      '/orders?orderId=ord-42',
    );
    expect(sanitizeRedirectPath('/invoices?invoiceId=inv-1#payments')).toBe(
      '/invoices?invoiceId=inv-1#payments',
    );
    expect(sanitizeRedirectPath('/auth/reset-password')).toBe(
      '/auth/reset-password',
    );
  });
});

describe('ErpProvider Auth Synchronization, Company Switch & Logout', () => {
  afterEach(() => {
    cleanup();
    authStateCallback = null;
    signOutMock.mockClear();
    refreshSessionMock.mockClear();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('bootstraps backend user and loads real ERP workspace automatically on SIGNED_IN (never stuck empty)', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url.includes('/api/v1/auth/bootstrap')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'user-1',
              email: 'owner@acme.test',
              fullName: 'Acme Owner',
              emailVerified: true,
            },
            companies: [
              {
                companyId: 'comp-1',
                name: 'Acme Industrial ERP',
                roleName: 'Owner',
                currency: 'USD',
                timezone: 'UTC',
              },
            ],
            activeCompanyId: 'comp-1',
            needsOnboarding: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/api/v1/workspace') && headers['X-Company-Id'] === 'comp-1') {
        return new Response(
          JSON.stringify({
            settings: {
              companyId: 'comp-1',
              companyName: 'Acme Industrial ERP',
              legalName: 'Acme Industrial ERP LLC',
              taxId: 'TAX-1',
              companyAddress: '',
              companyPhone: '',
              companyEmail: 'ops@acme.test',
              currency: 'USD',
              timezone: 'UTC',
              defaultTaxRate: 8,
              defaultPaymentTerms: 'Net 30',
              reps: ['Acme Owner'],
              teamMembers: [],
              currentUser: 'Acme Owner',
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
            leads: [],
            followUps: [],
            customers: [
              {
                id: 'cust-1',
                accountCode: 'CUST-1001',
                type: 'company',
                name: 'Real Buyer',
                companyName: 'Real Corp',
                email: 'buyer@realcorp.test',
                phone: '',
                billingAddress: '',
                shippingAddress: '',
                paymentTerms: 'Net 30',
                taxExempt: false,
                assignedRep: 'Acme Owner',
                status: 'Active',
                marketingOptIn: true,
                unsubscribedAt: null,
                notes: '',
                createdAt: '2026-12-12T00:00:00Z',
                updatedAt: '2026-12-12T00:00:00Z',
              },
            ],
            products: [],
            stockAdjustments: [],
            quotes: [],
            orders: [],
            invoices: [],
            activities: [],
            emailTemplates: [],
            recentEmails: [],
            automationLogs: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          title: 'Forbidden',
          status: 403,
          detail: 'Unauthorized company',
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ErpProvider>
        <WorkspaceProbe />
      </ErpProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent(
        'unauthenticated',
      );
    });

    // Simulate Supabase SIGNED_IN event (e.g., after OAuth callback or password login)
    await act(async () => {
      authStateCallback?.('SIGNED_IN', {
        access_token: 'valid-jwt-token',
        user: { id: 'user-1', email: 'owner@acme.test' },
      } as unknown as Session);
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('ready');
    });

    expect(screen.getByTestId('company-id')).toHaveTextContent('comp-1');
    expect(screen.getByTestId('company-name')).toHaveTextContent(
      'Acme Industrial ERP',
    );
    expect(screen.getByTestId('customer-count')).toHaveTextContent('1');

    // Attempt switching to unauthorized company -> must stay on comp-1!
    fireEvent.click(screen.getByText('Switch Bad'));
    await waitFor(() => {
      expect(screen.getByTestId('company-id')).toHaveTextContent('comp-1');
    });

    // Sign out clears workspace & localStorage cleanly
    fireEvent.click(screen.getByText('Logout'));
    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent(
        'unauthenticated',
      );
    });
    expect(screen.getByTestId('company-id')).toHaveTextContent('none');
    expect(screen.getByTestId('company-name')).toHaveTextContent('empty');
    expect(screen.getByTestId('customer-count')).toHaveTextContent('0');
    expect(localStorage.getItem('salesflow.activeCompanyId')).toBeNull();
  });

  it('opens ERP workspace directly without login or bearer token when authMode is disabled', async () => {
    window.__SALESFLOW_PUBLIC_CONFIG__ = {
      supabaseUrl: '',
      supabasePublishableKey: '',
      apiUrl: 'http://localhost:4000',
      authMode: 'disabled',
    };

    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      // Must NOT send an Authorization header when authMode === 'disabled'
      expect(headers.Authorization).toBeUndefined();

      if (url.includes('/api/v1/auth/bootstrap')) {
        return new Response(
          JSON.stringify({
            user: {
              id: '00000000-0000-4000-8000-000000000001',
              email: 'ops@direct.test',
              fullName: 'Direct Operator',
            },
            companies: [
              {
                companyId: 'comp-direct',
                name: 'Direct Ops ERP',
                roleName: 'Owner',
                currency: 'USD',
                timezone: 'UTC',
              },
            ],
            activeCompanyId: 'comp-direct',
            needsOnboarding: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/api/v1/workspace')) {
        return new Response(
          JSON.stringify({
            settings: {
              companyId: 'comp-direct',
              companyName: 'Direct Ops ERP',
              legalName: 'Direct Ops ERP LLC',
              taxId: '',
              companyAddress: '',
              companyPhone: '',
              companyEmail: 'ops@direct.test',
              currency: 'USD',
              timezone: 'UTC',
              defaultTaxRate: 5,
              defaultPaymentTerms: 'Net 30',
              reps: ['Direct Operator'],
              teamMembers: [],
              currentUser: 'Direct Operator',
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
            leads: [],
            followUps: [],
            customers: [],
            products: [],
            stockAdjustments: [],
            quotes: [],
            orders: [],
            invoices: [],
            activities: [],
            emailTemplates: [],
            recentEmails: [],
            automationLogs: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      render(
        <ErpProvider>
          <WorkspaceProbe />
        </ErpProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('company-name')).toHaveTextContent(
          'Direct Ops ERP',
        );
      });
      expect(screen.getByTestId('company-id')).toHaveTextContent('comp-direct');
    } finally {
      delete window.__SALESFLOW_PUBLIC_CONFIG__;
    }
  });
});
