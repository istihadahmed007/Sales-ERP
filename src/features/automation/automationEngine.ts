import type {
  AutomationAlert,
  Customer,
  ErpDatabase,
  FollowUpTask,
  Lead,
  Product,
  SalesOrder,
} from '../../types/erp';
import {
  diffDaysBetween,
  isDateBefore,
  isSameDayISO,
  todayISO,
} from '../../utils/date';
import { formatCurrency } from '../../utils/format';

export function isOpenLead(lead: Lead): boolean {
  return !lead.archived && lead.status !== 'Won' && lead.status !== 'Lost';
}

export function getLeadOpenOverdueTasks(
  leadId: string,
  followUps: FollowUpTask[],
  referenceTodayISO: string = todayISO(),
): FollowUpTask[] {
  return followUps.filter(
    (t) => t.leadId === leadId && !t.completed && isDateBefore(t.dueDate, referenceTodayISO),
  );
}

export function isLeadOverdue(
  lead: Lead,
  followUps: FollowUpTask[],
  referenceTodayISO: string = todayISO(),
): boolean {
  if (!isOpenLead(lead)) return false;
  const hasOverdueTask = getLeadOpenOverdueTasks(lead.id, followUps, referenceTodayISO).length > 0;
  const hasOverdueNextDate =
    Boolean(lead.nextFollowUp) && isDateBefore(lead.nextFollowUp, referenceTodayISO);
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
): { isRepeatCustomer: boolean; daysSinceLastOrder: number | null; lastOrderDate: string | null } {
  const { ordersCount, lastOrderDate } = getCustomerOrderStats(customer.id, orders);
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
  db: ErpDatabase,
  referenceDate: Date = new Date(),
): AutomationAlert[] {
  const today = todayISO(referenceDate);
  const { automation } = db.settings;
  const alerts: AutomationAlert[] = [];

  // 1. Flag leads with overdue follow-ups
  if (automation.enableOverdueFollowUpAlert) {
    for (const lead of db.leads) {
      if (isLeadOverdue(lead, db.followUps, today)) {
        const overdueTasks = getLeadOpenOverdueTasks(lead.id, db.followUps, today);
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

  // 2. Flag opportunities with no activity for N days (default 7)
  if (automation.enableStalledOpportunityAlert) {
    const threshold = Math.max(1, automation.stalledOpportunityDays);
    for (const lead of db.leads) {
      if (isLeadStalled(lead, threshold, today)) {
        const stalledDays = getStalledDays(lead, today);
        alerts.push({
          id: `auto-stalled-${lead.id}`,
          ruleId: 'stalled_opportunity',
          severity: 'warning',
          audience: 'manager',
          targetRep: lead.owner,
          title: `Stalled opportunity: ${lead.company}`,
          description: `No activity for ${stalledDays} days (threshold: ${threshold}d) • Stage: ${lead.status}.`,
          entityType: 'lead',
          entityId: lead.id,
          route: `/pipeline?leadId=${lead.id}`,
          createdAt: lead.lastActivityAt,
        });
      }
    }
  }

  // 3. Notify assigned rep when a follow-up is due today
  if (automation.enableRepDueTodayNotify) {
    for (const task of db.followUps) {
      if (task.completed) continue;
      if (isSameDayISO(task.dueDate, today)) {
        const lead = db.leads.find((l) => l.id === task.leadId);
        if (lead && isOpenLead(lead)) {
          alerts.push({
            id: `auto-due-today-${task.id}`,
            ruleId: 'rep_due_today',
            severity: 'info',
            audience: 'rep',
            targetRep: task.owner,
            title: `Follow-up due today for ${task.owner}`,
            description: `${task.title} — ${lead.company} (${task.priority} priority).`,
            entityType: 'lead',
            entityId: lead.id,
            route: `/leads?leadId=${lead.id}`,
            createdAt: task.dueDate,
          });
        }
      }
    }
  }

  // 4. Alert manager when a quote discount exceeds configurable threshold
  if (automation.enableHighDiscountManagerAlert) {
    const maxPct = automation.quoteDiscountThresholdPercent;
    for (const quote of db.quotes) {
      if (
        (quote.status === 'Draft' || quote.status === 'Sent') &&
        quote.discountPercent > maxPct
      ) {
        const customer = db.customers.find((c) => c.id === quote.customerId);
        const customerLabel = customer
          ? customer.companyName || customer.name
          : 'Unknown customer';
        alerts.push({
          id: `auto-discount-${quote.id}`,
          ruleId: 'quote_discount_threshold',
          severity: 'warning',
          audience: 'manager',
          targetRep: quote.owner,
          title: `Manager discount alert: ${quote.quoteNumber}`,
          description: `${quote.discountPercent}% discount (${formatCurrency(quote.discountAmount)}) exceeds ${maxPct}% limit for ${customerLabel}.`,
          entityType: 'quote',
          entityId: quote.id,
          route: `/quotes?quoteId=${quote.id}`,
          createdAt: quote.updatedAt,
        });
      }
    }
  }

  // 5. Flag products at or below reorder level
  if (automation.enableLowStockAlert) {
    for (const product of db.products) {
      if (isProductLowStock(product)) {
        const isOut = product.stockQuantity === 0;
        alerts.push({
          id: `auto-stock-${product.id}`,
          ruleId: 'low_stock',
          severity: isOut ? 'critical' : 'warning',
          audience: 'operations',
          title: isOut
            ? `Out of stock: ${product.sku}`
            : `Low stock warning: ${product.sku}`,
          description: `${product.name} has ${product.stockQuantity} ${product.unit} left (reorder level: ${product.reorderLevel}).`,
          entityType: 'inventory',
          entityId: product.id,
          route: `/inventory?productId=${product.id}`,
          createdAt: product.updatedAt,
        });
      }
    }
  }

  // 6. Repeat customer reorder reminder
  if (automation.enableCustomerReorderReminder) {
    const daysThreshold = Math.max(1, automation.customerReorderReminderDays);
    for (const customer of db.customers) {
      if (isCustomerReorderDue(customer, db.orders, daysThreshold, today)) {
        const { daysSinceLastOrder, lastOrderDate } = getCustomerDaysSinceLastOrder(
          customer,
          db.orders,
          today,
        );
        const label = customer.companyName || customer.name;
        alerts.push({
          id: `auto-reorder-${customer.id}`,
          ruleId: 'customer_reorder_reminder',
          severity: 'info',
          audience: 'rep',
          targetRep: customer.assignedRep,
          title: `Reorder reminder: ${label}`,
          description: `Repeat account has not ordered in ${daysSinceLastOrder} days (last order: ${lastOrderDate}; threshold: ${daysThreshold}d).`,
          entityType: 'customer',
          entityId: customer.id,
          route: `/customers/${customer.id}`,
          createdAt: lastOrderDate ?? customer.updatedAt,
        });
      }
    }
  }

  const severityOrder = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}
