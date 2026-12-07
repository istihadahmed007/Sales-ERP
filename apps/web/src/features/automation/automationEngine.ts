import type {
  AutomationAlert,
  Customer,
  ErpWorkspaceSnapshot,
  FollowUpTask,
  Lead,
  Product,
  SalesOrder,
} from '@salesflow/shared-types';
import {
  diffDaysBetween,
  isDateBefore,
  isSameDayISO,
  todayISO,
} from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { deriveInvoiceStatus } from '../invoices/invoiceService';

export function isOpenLead(lead: Lead): boolean {
  return !lead.archived && lead.status !== 'Won' && lead.status !== 'Lost';
}

export function getLeadOpenOverdueTasks(
  leadId: string,
  followUps: FollowUpTask[],
  referenceTodayISO: string = todayISO(),
): FollowUpTask[] {
  return followUps.filter(
    (t) =>
      t.leadId === leadId &&
      !t.completed &&
      isDateBefore(t.dueDate, referenceTodayISO),
  );
}

export function isLeadOverdue(
  lead: Lead,
  followUps: FollowUpTask[],
  referenceTodayISO: string = todayISO(),
): boolean {
  if (!isOpenLead(lead)) return false;
  const hasOverdueTask =
    getLeadOpenOverdueTasks(lead.id, followUps, referenceTodayISO).length > 0;
  const hasOverdueNextDate =
    Boolean(lead.nextFollowUp) &&
    isDateBefore(lead.nextFollowUp, referenceTodayISO);
  return hasOverdueTask || hasOverdueNextDate;
}

export function getStalledDays(
  lead: Lead,
  referenceTodayISO: string = todayISO(),
): number {
  const lastDate = lead.lastActivityAt.slice(0, 10);
  return Math.max(0, diffDaysBetween(lastDate, referenceTodayISO));
}

export function isLeadStalled(
  lead: Lead,
  stalledDaysThreshold: number,
  referenceTodayISO: string = todayISO(),
): boolean {
  if (!isOpenLead(lead)) return false;
  return getStalledDays(lead, referenceTodayISO) >= stalledDaysThreshold;
}

export function getCustomerOrderStats(
  customerId: string,
  orders: SalesOrder[],
): { ordersCount: number; lastOrderDate: string | null } {
  const validOrders = orders.filter(
    (o) => o.customerId === customerId && o.status !== 'Cancelled',
  );
  if (validOrders.length === 0) {
    return { ordersCount: 0, lastOrderDate: null };
  }
  const sorted = [...validOrders].sort((a, b) =>
    b.orderDate.localeCompare(a.orderDate),
  );
  return {
    ordersCount: validOrders.length,
    lastOrderDate: sorted[0].orderDate,
  };
}

export function getCustomerDaysSinceLastOrder(
  customer: Customer,
  orders: SalesOrder[],
  referenceTodayISO: string = todayISO(),
): {
  isRepeatCustomer: boolean;
  daysSinceLastOrder: number | null;
  lastOrderDate: string | null;
} {
  const { ordersCount, lastOrderDate } = getCustomerOrderStats(
    customer.id,
    orders,
  );
  const isRepeatCustomer = customer.status === 'Active' && ordersCount >= 2;
  if (!lastOrderDate) {
    return { isRepeatCustomer, daysSinceLastOrder: null, lastOrderDate: null };
  }
  return {
    isRepeatCustomer,
    daysSinceLastOrder: diffDaysBetween(lastOrderDate, referenceTodayISO),
    lastOrderDate,
  };
}

export function isCustomerReorderDue(
  customer: Customer,
  orders: SalesOrder[],
  reorderReminderDays: number,
  referenceTodayISO: string = todayISO(),
): boolean {
  const { isRepeatCustomer, daysSinceLastOrder } = getCustomerDaysSinceLastOrder(
    customer,
    orders,
    referenceTodayISO,
  );
  if (!isRepeatCustomer || daysSinceLastOrder === null) return false;
  return daysSinceLastOrder >= reorderReminderDays;
}

export function isProductLowStock(product: Product): boolean {
  return product.active && product.stockQuantity <= product.reorderLevel;
}

export function evaluateAutomationAlerts(
  snapshot: ErpWorkspaceSnapshot,
  referenceDate: Date = new Date(),
): AutomationAlert[] {
  const today = todayISO(referenceDate, snapshot.settings.timezone);
  const currency = snapshot.settings.currency || 'USD';
  const { automation } = snapshot.settings;
  const alerts: AutomationAlert[] = [];

  if (automation.enableOverdueFollowUpAlert) {
    for (const lead of snapshot.leads) {
      if (isLeadOverdue(lead, snapshot.followUps, today)) {
        const overdueTasks = getLeadOpenOverdueTasks(
          lead.id,
          snapshot.followUps,
          today,
        );
        const earliestDate =
          overdueTasks.length > 0
            ? overdueTasks.map((t) => t.dueDate).sort()[0]
            : lead.nextFollowUp;
        const daysOver = Math.max(1, diffDaysBetween(earliestDate, today));
        alerts.push({
          id: `auto-overdue-${lead.id}`,
          ruleId: 'overdue_followup',
          severity: 'critical',
          audience: 'rep',
          targetRep: lead.owner,
          title: `Overdue follow-up: ${lead.company}`,
          description: `${lead.name} (${lead.owner}) has a follow-up ${daysOver}d overdue.`,
          entityType: 'lead',
          entityId: lead.id,
          route: `/leads?leadId=${lead.id}`,
          createdAt: earliestDate,
        });
      }
    }
  }

  if (automation.enableStalledOpportunityAlert) {
    const threshold = Math.max(1, automation.stalledOpportunityDays);
    for (const lead of snapshot.leads) {
      if (isLeadStalled(lead, threshold, today)) {
        const stalledDays = getStalledDays(lead, today);
        alerts.push({
          id: `auto-stalled-${lead.id}`,
          ruleId: 'stalled_opportunity',
          severity: 'warning',
          audience: 'manager',
          targetRep: lead.owner,
          title: `Inactive lead (${stalledDays}d): ${lead.company}`,
          description: `No activity for ${stalledDays} days in stage ${lead.status}.`,
          entityType: 'lead',
          entityId: lead.id,
          route: `/leads?leadId=${lead.id}`,
          createdAt: lead.lastActivityAt,
        });
      }
    }
  }

  if (automation.enableRepDueTodayNotify) {
    for (const lead of snapshot.leads) {
      if (!isOpenLead(lead)) continue;
      const dueTasksToday = snapshot.followUps.filter(
        (t) =>
          t.leadId === lead.id && !t.completed && isSameDayISO(t.dueDate, today),
      );
      const nextFollowUpToday = isSameDayISO(lead.nextFollowUp, today);
      if (dueTasksToday.length > 0 || nextFollowUpToday) {
        alerts.push({
          id: `auto-due-today-${lead.id}`,
          ruleId: 'rep_due_today',
          severity: 'info',
          audience: 'rep',
          targetRep: lead.owner,
          title: `Follow-up due today: ${lead.company}`,
          description:
            dueTasksToday[0]?.title ??
            `Scheduled check-in with ${lead.name} (${lead.owner}).`,
          entityType: 'lead',
          entityId: lead.id,
          route: `/leads?leadId=${lead.id}`,
          createdAt: today,
        });
      }
    }
  }

  if (automation.enableHighDiscountManagerAlert) {
    const threshold = Math.max(0, automation.quoteDiscountThresholdPercent);
    for (const quote of snapshot.quotes) {
      if (quote.status === 'Rejected' || quote.status === 'Expired') continue;
      if (quote.discountPercent > threshold) {
        const customer = snapshot.customers.find(
          (c) => c.id === quote.customerId,
        );
        const customerLabel =
          customer?.companyName || customer?.name || 'Customer';
        alerts.push({
          id: `auto-discount-${quote.id}`,
          ruleId: 'quote_discount_threshold',
          severity: 'warning',
          audience: 'manager',
          targetRep: quote.owner,
          title: `Discount review: ${quote.quoteNumber} (${quote.discountPercent}%)`,
          description: `${quote.owner} quoted ${customerLabel} at ${quote.discountPercent}% off (${formatCurrency(quote.total, currency)}).`,
          entityType: 'quote',
          entityId: quote.id,
          route: `/quotes?quoteId=${quote.id}`,
          createdAt: quote.createdAt,
        });
      }
    }
  }

  if (automation.enableQuoteFollowUpAlert) {
    for (const quote of snapshot.quotes) {
      if (quote.status !== 'Sent') continue;
      const daysSent = diffDaysBetween(quote.issueDate, today);
      if (daysSent >= automation.quoteFollowUpDays) {
        alerts.push({
          id: `auto-quote-fu-${quote.id}`,
          ruleId: 'quote_followup',
          severity: 'warning',
          audience: 'rep',
          targetRep: quote.owner,
          title: `Quote awaiting response: ${quote.quoteNumber}`,
          description: `Sent ${daysSent}d ago (${formatCurrency(quote.total, currency)}).`,
          entityType: 'quote',
          entityId: quote.id,
          route: `/quotes?quoteId=${quote.id}`,
          createdAt: quote.issueDate,
        });
      }
    }
  }

  if (automation.enableLowStockAlert) {
    for (const product of snapshot.products) {
      if (isProductLowStock(product)) {
        const isOut = product.stockQuantity === 0;
        alerts.push({
          id: `auto-lowstock-${product.id}`,
          ruleId: 'low_stock',
          severity: isOut ? 'critical' : 'warning',
          audience: 'operations',
          title: isOut
            ? `Out of stock: ${product.sku}`
            : `Low stock: ${product.sku}`,
          description: `${product.name} has ${product.stockQuantity} ${product.unit} left (reorder <= ${product.reorderLevel}).`,
          entityType: 'inventory',
          entityId: product.id,
          route: `/inventory?productId=${product.id}`,
          createdAt: product.updatedAt,
        });
      }
    }
  }

  if (automation.enableCustomerReorderReminder) {
    const windowDays = Math.max(1, automation.customerReorderReminderDays);
    for (const customer of snapshot.customers) {
      if (isCustomerReorderDue(customer, snapshot.orders, windowDays, today)) {
        const { daysSinceLastOrder } = getCustomerDaysSinceLastOrder(
          customer,
          snapshot.orders,
          today,
        );
        const label = customer.companyName || customer.name;
        alerts.push({
          id: `auto-reorder-${customer.id}`,
          ruleId: 'customer_reorder_reminder',
          severity: 'info',
          audience: 'rep',
          targetRep: customer.assignedRep,
          title: `Reorder check-in: ${label}`,
          description: `Repeat buyer has not ordered in ${daysSinceLastOrder} days.`,
          entityType: 'customer',
          entityId: customer.id,
          route: `/customers/${customer.id}`,
          createdAt: today,
        });
      }
    }
  }

  for (const inv of snapshot.invoices) {
    const st = deriveInvoiceStatus(inv, today);
    if (st === 'Draft' || st === 'Paid') continue;
    if (automation.enableOverdueInvoiceNotification && st === 'Overdue') {
      const daysOver = Math.max(1, diffDaysBetween(inv.dueDate, today));
      alerts.push({
        id: `auto-inv-overdue-${inv.id}`,
        ruleId: 'invoice_overdue',
        severity: 'critical',
        audience: 'finance',
        title: `Overdue invoice: ${inv.invoiceNumber}`,
        description: `${formatCurrency(inv.balanceDue, currency)} balance is ${daysOver}d past due.`,
        entityType: 'invoice',
        entityId: inv.id,
        route: `/invoices?invoiceId=${inv.id}`,
        createdAt: inv.dueDate,
      });
    } else if (automation.enableInvoiceDueReminder) {
      const daysUntil = diffDaysBetween(today, inv.dueDate);
      if (daysUntil >= 0 && daysUntil <= automation.invoiceDueSoonDays) {
        alerts.push({
          id: `auto-inv-due-${inv.id}`,
          ruleId: 'invoice_due_soon',
          severity: 'warning',
          audience: 'finance',
          title: `Invoice due in ${daysUntil}d: ${inv.invoiceNumber}`,
          description: `${formatCurrency(inv.balanceDue, currency)} due on ${inv.dueDate}.`,
          entityType: 'invoice',
          entityId: inv.id,
          route: `/invoices?invoiceId=${inv.id}`,
          createdAt: inv.dueDate,
        });
      }
    }
  }

  const severityOrder: Record<AutomationAlert['severity'], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  return alerts.sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity],
  );
}
