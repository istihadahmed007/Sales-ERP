import {
  LEAD_STAGES,
  QUOTE_STATUSES,
  type Customer,
  type Invoice,
  type Lead,
  type LeadStage,
  type Product,
  type Quote,
  type QuoteStatus,
  type SalesOrder,
} from '@salesflow/shared-types';
import { diffDaysBetween, todayISO } from '@/utils/date';
import { roundCurrency } from '@/utils/format';
import { deriveInvoiceStatus } from '../invoices/invoiceService';

export interface ReportFilter {
  fromDate: string;
  toDate: string;
  rep: string;
}

function isWithinRange(dateStr: string, fromDate: string, toDate: string): boolean {
  const day = dateStr.slice(0, 10);
  if (fromDate && day < fromDate) return false;
  if (toDate && day > toDate) return false;
  return true;
}

export interface SalesByProductRow {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  unitsSold: number;
  revenue: number;
  estimatedCost: number;
  grossProfit: number;
  marginPercent: number;
}

export function buildSalesByProductReport(
  orders: SalesOrder[],
  products: Product[],
  filter: ReportFilter,
): SalesByProductRow[] {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const aggMap = new Map<
    string,
    { sku: string; productName: string; unitsSold: number; revenue: number }
  >();

  for (const order of orders) {
    if (order.status === 'Cancelled') continue;
    if (filter.rep !== 'ALL' && order.owner !== filter.rep) continue;
    if (!isWithinRange(order.orderDate, filter.fromDate, filter.toDate)) continue;

    const discountMultiplier =
      order.subtotal > 0
        ? Math.max(0, (order.subtotal - order.discountAmount) / order.subtotal)
        : Math.max(0, 1 - (order.discountPercent || 0) / 100);

    for (const item of order.lineItems) {
      const discountedLineRevenue = roundCurrency(
        item.lineTotal * discountMultiplier,
      );
      const existing = aggMap.get(item.productId);
      if (existing) {
        existing.unitsSold += item.quantity;
        existing.revenue = roundCurrency(existing.revenue + discountedLineRevenue);
      } else {
        aggMap.set(item.productId, {
          sku: item.sku,
          productName: item.productName,
          unitsSold: item.quantity,
          revenue: discountedLineRevenue,
        });
      }
    }
  }

  return Array.from(aggMap.entries())
    .map(([productId, agg]) => {
      const product = productMap.get(productId);
      const unitCost = product?.cost ?? 0;
      const estimatedCost = roundCurrency(unitCost * agg.unitsSold);
      const grossProfit = roundCurrency(agg.revenue - estimatedCost);
      const marginPercent =
        agg.revenue > 0 ? (grossProfit / agg.revenue) * 100 : 0;

      return {
        productId,
        sku: agg.sku,
        productName: agg.productName,
        category: product?.category ?? 'Uncategorized',
        unitsSold: agg.unitsSold,
        revenue: agg.revenue,
        estimatedCost,
        grossProfit,
        marginPercent,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export interface LeadConversionRow {
  stage: LeadStage;
  leadCount: number;
  sharePercent: number;
  totalValue: number;
  averageValue: number;
}

export function buildLeadConversionReport(
  leads: Lead[],
  filter: ReportFilter,
): { rows: LeadConversionRow[]; totalLeads: number; winRate: number } {
  const filteredLeads = leads.filter((lead) => {
    if (lead.archived) return false;
    if (filter.rep !== 'ALL' && lead.owner !== filter.rep) return false;
    return isWithinRange(lead.createdAt, filter.fromDate, filter.toDate);
  });

  const totalLeads = filteredLeads.length;
  const rows: LeadConversionRow[] = LEAD_STAGES.map((stage) => {
    const inStage = filteredLeads.filter((l) => l.status === stage);
    const totalValue = roundCurrency(
      inStage.reduce((s, l) => s + l.estimatedValue, 0),
    );
    return {
      stage,
      leadCount: inStage.length,
      sharePercent: totalLeads > 0 ? (inStage.length / totalLeads) * 100 : 0,
      totalValue,
      averageValue:
        inStage.length > 0 ? roundCurrency(totalValue / inStage.length) : 0,
    };
  });

  const wonCount = filteredLeads.filter((l) => l.status === 'Won').length;
  const closedCount = filteredLeads.filter(
    (l) => l.status === 'Won' || l.status === 'Lost',
  ).length;
  const winRate = closedCount > 0 ? (wonCount / closedCount) * 100 : 0;

  return { rows, totalLeads, winRate };
}

export interface QuotesOutcomeRow {
  status: QuoteStatus;
  count: number;
  totalValue: number;
  sharePercent: number;
}

export function buildQuotesOutcomeReport(
  quotes: Quote[],
  filter: ReportFilter,
): { rows: QuotesOutcomeRow[]; acceptanceRate: number; totalQuotes: number } {
  const filtered = quotes.filter((q) => {
    if (filter.rep !== 'ALL' && q.owner !== filter.rep) return false;
    return isWithinRange(q.issueDate, filter.fromDate, filter.toDate);
  });

  const totalQuotes = filtered.length;
  const rows: QuotesOutcomeRow[] = QUOTE_STATUSES.map((status) => {
    const matching = filtered.filter((q) => q.status === status);
    return {
      status,
      count: matching.length,
      totalValue: roundCurrency(matching.reduce((s, q) => s + q.total, 0)),
      sharePercent: totalQuotes > 0 ? (matching.length / totalQuotes) * 100 : 0,
    };
  });

  const accepted = filtered.filter((q) => q.status === 'Accepted').length;
  const decided = filtered.filter(
    (q) =>
      q.status === 'Accepted' || q.status === 'Rejected' || q.status === 'Expired',
  ).length;

  return {
    rows,
    totalQuotes,
    acceptanceRate: decided > 0 ? (accepted / decided) * 100 : 0,
  };
}

export interface OutstandingInvoiceReportRow {
  invoiceId: string;
  invoiceNumber: string;
  orderNumber: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  status: string;
  total: number;
  amountPaid: number;
  balanceDue: number;
  daysOverdue: number;
  agingBucket: 'Current' | '1-30 Days' | '31-60 Days' | '60+ Days';
}

export function buildOutstandingInvoicesReport(
  invoices: Invoice[],
  customers: Customer[],
  orders: SalesOrder[],
  filter: ReportFilter,
  referenceTodayISO: string = todayISO(),
): OutstandingInvoiceReportRow[] {
  const rows: OutstandingInvoiceReportRow[] = [];

  for (const inv of invoices) {
    const status = deriveInvoiceStatus(inv, referenceTodayISO);
    if (status === 'Draft' || status === 'Paid') continue;
    if (!isWithinRange(inv.issueDate, filter.fromDate, filter.toDate)) continue;

    if (filter.rep !== 'ALL') {
      const order = orders.find((o) => o.id === inv.orderId);
      const customer = customers.find((c) => c.id === inv.customerId);
      const rep = order?.owner ?? customer?.assignedRep;
      if (rep !== filter.rep) continue;
    }

    const customer = customers.find((c) => c.id === inv.customerId);
    const customerName = customer
      ? customer.companyName || customer.name
      : 'Unknown Customer';
    const rawDelta = diffDaysBetween(inv.dueDate, referenceTodayISO);
    const daysOverdue = Math.max(0, rawDelta);

    let agingBucket: OutstandingInvoiceReportRow['agingBucket'] = 'Current';
    if (daysOverdue > 60) agingBucket = '60+ Days';
    else if (daysOverdue > 30) agingBucket = '31-60 Days';
    else if (daysOverdue > 0) agingBucket = '1-30 Days';

    rows.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      orderNumber: inv.orderNumber,
      customerName,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      status,
      total: inv.total,
      amountPaid: inv.amountPaid,
      balanceDue: inv.balanceDue,
      daysOverdue,
      agingBucket,
    });
  }

  return rows.sort(
    (a, b) => b.daysOverdue - a.daysOverdue || b.balanceDue - a.balanceDue,
  );
}
