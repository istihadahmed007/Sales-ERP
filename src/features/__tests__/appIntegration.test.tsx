// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';

describe('Northstar Sales ERP — End-to-End UI Integration', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, '', '/');
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it('navigates all 10 main sections and opens alerts without errors', () => {
    render(<App />);

    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    const links: Array<[RegExp, RegExp]> = [
      [/^Dashboard/i, /Welcome back,/i],
      [/^Leads/i, /^Leads$/i],
      [/^Customers/i, /^Customers$/i],
      [/^Sales Pipeline/i, /^Sales Pipeline$/i],
      [/^Quotes/i, /^Quotes$/i],
      [/^Orders/i, /^Sales Orders$/i],
      [/^Products & Inventory/i, /^Products & Inventory$/i],
      [/^Invoices/i, /^Invoices & Payments$/i],
      [/^Reports/i, /^Reports & Analytics$/i],
      [/^Settings/i, /^Settings & Automation Rules$/i],
    ];

    for (const [linkRegex, headingRegex] of links) {
      fireEvent.click(within(nav).getByRole('link', { name: linkRegex }));
      expect(
        screen.getByRole('heading', { level: 1, name: headingRegex }),
      ).toBeTruthy();
    }

    // Open top-bar automation notifications popover
    fireEvent.click(
      screen.getByRole('button', { name: /Automation notifications/i }),
    );
    expect(
      screen.getByRole('dialog', { name: /In-app automation alerts/i }),
    ).toBeTruthy();
  });

  it('creates a lead, adds a follow-up task, and moves stages in pipeline', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });

    fireEvent.click(within(nav).getByRole('link', { name: /^Leads/i }));
    fireEvent.click(screen.getByRole('button', { name: /New Lead/i }));

    fireEvent.change(screen.getByLabelText(/Contact Name/i), {
      target: { value: 'Samira Patel' },
    });
    fireEvent.change(screen.getByLabelText(/Company \/ Business/i), {
      target: { value: 'Lakeview Catering Group' },
    });
    fireEvent.change(screen.getByLabelText(/Estimated Value/i), {
      target: { value: '7200' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Lead/i }));

    const leadBtn = screen.getByRole('button', {
      name: /Lakeview Catering Group Samira Patel/i,
    });
    expect(leadBtn).toBeTruthy();

    // Open lead drawer and add follow-up task
    fireEvent.click(leadBtn);
    const dialog = screen.getByRole('dialog', {
      name: /Lakeview Catering Group/i,
    });
    fireEvent.change(
      within(dialog).getByLabelText(/Follow-up task description/i),
      {
        target: { value: 'Send wholesale sample box' },
      },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: /^Add$/i }));
    expect(within(dialog).getByText('Send wholesale sample box')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Close panel/i }));

    // Move stage on Pipeline board
    fireEvent.click(within(nav).getByRole('link', { name: /^Sales Pipeline/i }));
    const stageSelect = screen.getByLabelText(
      'Move Lakeview Catering Group to stage',
    ) as HTMLSelectElement;
    fireEvent.change(stageSelect, { target: { value: 'Proposal' } });
    expect(stageSelect.value).toBe('Proposal');
  });

  it('paginates customers and opens customer profile with reorder reminder', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    fireEvent.click(within(nav).getByRole('link', { name: /^Customers/i }));

    expect(screen.getByText(/Page 1 of 2/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next page/i }));
    expect(screen.getByText(/Page 2 of 2/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Previous page/i }));

    // Search for Harbor Bistro and open profile
    fireEvent.change(screen.getByLabelText(/Search customers/i), {
      target: { value: 'Harbor Bistro' },
    });
    fireEvent.click(
      screen.getByRole('link', { name: /Harbor Bistro Hospitality Group/i }),
    );

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Harbor Bistro Hospitality Group/i,
      }),
    ).toBeTruthy();
    expect(screen.getByText(/Customer Reorder Reminder/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Quotes \(/i }));
    fireEvent.click(screen.getByRole('button', { name: /Invoices \(/i }));
  });

  it('shows manager discount alert, blocks overselling on quote conversion, and converts valid quote', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    fireEvent.click(within(nav).getByRole('link', { name: /^Quotes/i }));

    // Test high discount warning inside quote editor
    fireEvent.click(screen.getByRole('button', { name: /New Quote/i }));
    fireEvent.change(screen.getByLabelText(/Discount \(%\)/i), {
      target: { value: '20' },
    });
    expect(
      screen.getByText(/Manager Approval Alert: High Discount \(20%\)/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Attempt converting QT-YYYY-0102 which exceeds Stretch Wrap stock (12 > 8)
    const year = new Date().getFullYear();
    fireEvent.click(screen.getByRole('button', { name: `QT-${year}-0102` }));
    fireEvent.click(
      screen.getByRole('button', { name: /Convert to Sales Order/i }),
    );
    const confirmDialog = screen.getByRole('dialog', {
      name: /Convert Quote to Sales Order\?/i,
    });
    fireEvent.click(
      within(confirmDialog).getByRole('button', { name: /^Convert to Order$/i }),
    );

    expect(
      screen.getByRole('dialog', {
        name: /Insufficient Stock to Fulfill Order/i,
      }),
    ).toBeTruthy();
    expect(screen.getByText(/Short by 4/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Close panel/i }));

    // Convert QT-YYYY-0104 which has sufficient stock
    fireEvent.click(screen.getByRole('button', { name: `QT-${year}-0104` }));
    fireEvent.click(
      screen.getByRole('button', { name: /Convert to Sales Order/i }),
    );
    const confirmValid = screen.getByRole('dialog', {
      name: /Convert Quote to Sales Order\?/i,
    });
    fireEvent.click(
      within(confirmValid).getByRole('button', { name: /^Convert to Order$/i }),
    );

    // Should navigate to Orders with the newly created order drawer open
    expect(
      screen.getByRole('heading', { level: 1, name: /Sales Orders/i }),
    ).toBeTruthy();
    expect(screen.getAllByText(`QT-${year}-0104`).length).toBeGreaterThan(0);

    // Verify stock adjustment log records the order allocation
    fireEvent.click(
      within(nav).getByRole('link', { name: /^Products & Inventory/i }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Stock Adjustment History/i }),
    );
    expect(
      screen.getAllByText(`Allocated to sales order SO-${year}-0210`),
    ).toHaveLength(2);
  });

  it('creates an invoice from an order, records payment, and updates dashboard', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    fireEvent.click(within(nav).getByRole('link', { name: /^Invoices/i }));

    fireEvent.click(
      screen.getByRole('button', { name: /Create Invoice from Order/i }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Generate Invoice/i }));

    // Newly created invoice drawer should open; record full payment
    fireEvent.click(screen.getByRole('button', { name: /Record Payment/i }));
    const payModal = screen.getByRole('dialog', { name: /Record Payment/i });
    fireEvent.change(within(payModal).getByLabelText(/Reference Number/i), {
      target: { value: 'ACH-999111' },
    });
    fireEvent.click(
      within(payModal).getByRole('button', { name: /Record Payment/i }),
    );

    expect(screen.getByText('ACH-999111')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close panel/i }));

    // Verify Dashboard updates and period filter works
    fireEvent.click(within(nav).getByRole('link', { name: /^Dashboard/i }));
    expect(screen.getByText(/ACH-999111/i)).toBeTruthy();

    const periodSelect = screen.getByLabelText(/Period:/i) as HTMLSelectElement;
    fireEvent.change(periodSelect, { target: { value: '7d' } });
    expect(periodSelect.value).toBe('7d');
  });

  it('allows switching reports and restoring sample data in settings', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });

    fireEvent.click(within(nav).getByRole('link', { name: /^Reports/i }));
    fireEvent.click(screen.getByRole('button', { name: /Sales by Rep/i }));
    expect(
      screen.getByRole('columnheader', { name: /Quote Win Rate/i }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /Outstanding Invoices/i }),
    );
    expect(screen.getByText(/Outstanding Invoices & Aging/i)).toBeTruthy();

    fireEvent.click(within(nav).getByRole('link', { name: /^Settings/i }));
    expect(
      screen.getByText(/Live Automation Rule Diagnostics/i),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /Restore Sample Data/i }),
    );
    const resetDialog = screen.getByRole('dialog', {
      name: /Restore sample wholesale data\?/i,
    });
    fireEvent.click(
      within(resetDialog).getByRole('button', {
        name: /^Restore Sample Data$/i,
      }),
    );
    expect(screen.getByText(/Sample data restored/i)).toBeTruthy();
  });

  it('supports Dashboard Bento cards, quick actions, and navigation rail toggle', () => {
    render(<App />);

    // Verify Bento Dashboard sections
    expect(screen.getByText(/Notifications & Activity/i)).toBeTruthy();
    expect(screen.getByText(/Follow-ups Due Today/i)).toBeTruthy();
    expect(screen.getByText(/Pipeline by Stage/i)).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: /Low-Stock Alerts/i }),
    ).toBeTruthy();
    expect(screen.getByText(/Sales Performance/i)).toBeTruthy();

    // Test slim lavender rail expand/collapse toggle
    const expandBtn = screen.getByRole('button', {
      name: /Expand navigation rail/i,
    });
    fireEvent.click(expandBtn);
    expect(
      screen.getByRole('button', { name: /Collapse navigation rail/i }),
    ).toBeTruthy();

    // Test Quick Action: Add lead directly from Dashboard
    fireEvent.click(screen.getByRole('button', { name: /Add lead/i }));
    const leadModal = screen.getByRole('dialog', { name: /New Sales Lead/i });
    fireEvent.change(within(leadModal).getByLabelText(/Contact Name/i), {
      target: { value: 'Nadia Sterling' },
    });
    fireEvent.change(within(leadModal).getByLabelText(/Company \/ Business/i), {
      target: { value: 'Sterling Grocers' },
    });
    fireEvent.click(
      within(leadModal).getByRole('button', { name: /Create Lead/i }),
    );
    expect(screen.getByText(/Lead added: Sterling Grocers/i)).toBeTruthy();

    // Test Quick Action: Create quote directly from Dashboard
    fireEvent.click(screen.getByRole('button', { name: /Create quote/i }));
    expect(
      screen.getByRole('dialog', { name: /Create Wholesale Quote/i }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Test Quick Action: Record payment directly from Dashboard
    fireEvent.click(screen.getByRole('button', { name: /Record payment/i }));
    const picker = screen.getByRole('dialog', {
      name: /Select Open Invoice to Record Payment/i,
    });
    const firstInvBtn = within(picker).getAllByRole('button')[1];
    fireEvent.click(firstInvBtn);
    expect(
      screen.getByRole('dialog', { name: /Record Payment/i }),
    ).toBeTruthy();
  });
});
