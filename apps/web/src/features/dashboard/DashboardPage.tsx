'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  FileText,
  Package,
  Plus,
  Receipt,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import {
  InvoiceStatusBadge,
  LeadStageBadge,
  PriorityBadge,
} from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { deriveInvoiceStatus } from '@/features/invoices/invoiceService';
import { useErp } from '@/features/store/useErp';
import {
  addDaysISO,
  formatDate,
  formatDateTime,
  isDateBefore,
  todayISO,
} from '@/utils/date';
import { formatCompactCurrency, formatCurrency } from '@/utils/format';
import { LEAD_STAGES } from '@salesflow/shared-types';

export function DashboardPage() {
  const { db, currency, timezone, automationAlerts, toggleFollowUpTask } =
    useErp();
  const [calendarOpen, setCalendarOpen] = useState(false);

  const today = todayISO(undefined, timezone);
  const nextWeek = addDaysISO(today, 7);

  const customerMap = useMemo(
    () => new Map(db.customers.map((c) => [c.id, c])),
    [db.customers],
  );
  const leadMap = useMemo(
    () => new Map(db.leads.map((l) => [l.id, l])),
    [db.leads],
  );

  const metrics = useMemo(() => {
    const openLeads = db.leads.filter(
      (l) => !l.archived && l.status !== 'Won' && l.status !== 'Lost',
    );
    const pipelineValue = openLeads.reduce(
      (sum, l) => sum + l.estimatedValue,
      0,
    );

    const activeQuotes = db.quotes.filter(
      (q) => q.status === 'Draft' || q.status === 'Sent',
    );
    const activeQuoteValue = activeQuotes.reduce((s, q) => s + q.total, 0);

    const validOrders = db.orders.filter((o) => o.status !== 'Cancelled');
    const ordersRevenue = validOrders.reduce((s, o) => s + o.total, 0);

    let outstandingAR = 0;
    let overdueCount = 0;
    let totalCollected = 0;
    for (const inv of db.invoices) {
      totalCollected += inv.amountPaid;
      const status = deriveInvoiceStatus(inv, today);
      if (status !== 'Draft' && status !== 'Paid') {
        outstandingAR += inv.balanceDue;
      }
      if (status === 'Overdue') overdueCount += 1;
    }

    const lowStockProducts = db.products.filter(
      (p) => p.active && p.stockQuantity <= p.reorderLevel,
    );

    return {
      openLeadsCount: openLeads.length,
      pipelineValue,
      activeQuotesCount: activeQuotes.length,
      activeQuoteValue,
      ordersCount: validOrders.length,
      ordersRevenue,
      outstandingAR,
      overdueCount,
      totalCollected,
      lowStockCount: lowStockProducts.length,
    };
  }, [db.leads, db.quotes, db.orders, db.invoices, db.products, today]);

  const stageBreakdown = useMemo(() => {
    const active = db.leads.filter((l) => !l.archived);
    const maxCount = Math.max(
      1,
      ...LEAD_STAGES.map(
        (stage) => active.filter((l) => l.status === stage).length,
      ),
    );
    return LEAD_STAGES.map((stage) => {
      const items = active.filter((l) => l.status === stage);
      const value = items.reduce((s, l) => s + l.estimatedValue, 0);
      return {
        stage,
        count: items.length,
        value,
        widthPct: Math.round((items.length / maxCount) * 100),
      };
    });
  }, [db.leads]);

  const monthlyTrend = useMemo(() => {
    const buckets = new Map<
      string,
      { label: string; orders: number; collected: number }
    >();
    const [baseYear, baseMonth] = today.split('-').map(Number);
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(Date.UTC(baseYear, (baseMonth || 1) - 1 - i, 1));
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = dt.toLocaleDateString('en-US', {
        month: 'short',
        timeZone: 'UTC',
      });
      buckets.set(key, { label, orders: 0, collected: 0 });
    }

    for (const ord of db.orders) {
      if (ord.status === 'Cancelled') continue;
      const key = ord.orderDate.slice(0, 7);
      const bucket = buckets.get(key);
      if (bucket) bucket.orders += ord.total;
    }
    for (const inv of db.invoices) {
      for (const p of inv.payments) {
        const key = p.date.slice(0, 7);
        const bucket = buckets.get(key);
        if (bucket) bucket.collected += p.amount;
      }
    }

    const rows = Array.from(buckets.entries()).map(([key, v]) => ({
      key,
      ...v,
    }));
    const maxAmount = Math.max(
      1,
      ...rows.flatMap((r) => [r.orders, r.collected]),
    );
    return rows.map((r) => ({
      ...r,
      orderPct: Math.round((r.orders / maxAmount) * 100),
      collectedPct: Math.round((r.collected / maxAmount) * 100),
    }));
  }, [db.orders, db.invoices]);

  const upcomingTasks = useMemo(
    () =>
      db.followUps
        .filter((t) => !t.completed && t.dueDate <= nextWeek)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 8),
    [db.followUps, nextWeek],
  );

  const upcomingInvoices = useMemo(
    () =>
      db.invoices
        .filter((inv) => {
          const st = deriveInvoiceStatus(inv, today);
          return st !== 'Draft' && st !== 'Paid';
        })
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 6),
    [db.invoices, today],
  );

  const isEmptyWorkspace =
    db.contacts.length === 0 &&
    db.leads.length === 0 &&
    db.customers.length === 0 &&
    db.products.length === 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${db.settings.companyName} Overview`}
        description="Live operational metrics across pipeline, inventory allocation, receivables, and automation."
        actions={
          <>
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-sm font-medium text-navy-900 hover:bg-lavender-50"
            >
              <Calendar className="h-4 w-4 text-lavender-600" />
              Schedule View
            </button>
            <Link
              href="/quotes?new=1"
              className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              New Quote
            </Link>
          </>
        }
      />

      {/* Empty Workspace Onboarding Checklist */}
      {isEmptyWorkspace && (
        <div className="rounded-2xl border border-lavender-200 bg-gradient-to-br from-lavender-50 via-white to-[#f6f5ff] p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-lavender-100 px-2.5 py-0.5 text-xs font-semibold text-lavender-800">
                <Sparkles className="h-3.5 w-3.5" />
                Clean Production Workspace
              </div>
              <h2 className="mt-2 text-lg font-bold text-navy-900">
                Your ERP database is ready for real business data
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-[#52536b]">
                Zero sample or placeholder records exist in your workspace. Start
                by connecting Google Contacts &amp; email, importing your product
                catalog, or creating your first customer or lead.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/settings?tab=integrations"
                className="rounded-xl bg-lavender-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-lavender-700"
              >
                Connect Google &amp; Email
              </Link>
              <Link
                href="/contacts"
                className="rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
              >
                Import Contacts
              </Link>
              <Link
                href="/inventory"
                className="rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
              >
                Add Products
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
        <Link
          href="/pipeline"
          className="group rounded-2xl border border-[#e6e5f5] bg-white p-4 transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64657e]">
              Open Pipeline
            </span>
            <TrendingUp className="h-4 w-4 text-lavender-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-navy-900">
            {formatCompactCurrency(metrics.pipelineValue, currency)}
          </p>
          <p className="mt-1 text-xs text-[#8a8ba6]">
            {metrics.openLeadsCount} active lead
            {metrics.openLeadsCount === 1 ? '' : 's'}
          </p>
        </Link>

        <Link
          href="/quotes"
          className="group rounded-2xl border border-[#e6e5f5] bg-white p-4 transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64657e]">
              Open Quotes
            </span>
            <FileText className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-navy-900">
            {formatCompactCurrency(metrics.activeQuoteValue, currency)}
          </p>
          <p className="mt-1 text-xs text-[#8a8ba6]">
            {metrics.activeQuotesCount} Draft / Sent
          </p>
        </Link>

        <Link
          href="/orders"
          className="group rounded-2xl border border-[#e6e5f5] bg-white p-4 transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64657e]">
              Orders Revenue
            </span>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-navy-900">
            {formatCompactCurrency(metrics.ordersRevenue, currency)}
          </p>
          <p className="mt-1 text-xs text-[#8a8ba6]">
            {metrics.ordersCount} confirmed order
            {metrics.ordersCount === 1 ? '' : 's'}
          </p>
        </Link>

        <Link
          href="/invoices"
          className="group rounded-2xl border border-[#e6e5f5] bg-white p-4 transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64657e]">
              Outstanding A/R
            </span>
            <Receipt className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-navy-900">
            {formatCompactCurrency(metrics.outstandingAR, currency)}
          </p>
          <p
            className={`mt-1 text-xs ${
              metrics.overdueCount > 0
                ? 'font-semibold text-rose-700'
                : 'text-[#8a8ba6]'
            }`}
          >
            {metrics.overdueCount} overdue ·{' '}
            {formatCompactCurrency(metrics.totalCollected, currency)} collected
          </p>
        </Link>

        <Link
          href="/inventory"
          className="group rounded-2xl border border-[#e6e5f5] bg-white p-4 transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64657e]">
              Low Stock Alerts
            </span>
            <Package className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-navy-900">
            {metrics.lowStockCount}
          </p>
          <p className="mt-1 text-xs text-[#8a8ba6]">
            {db.products.filter((p) => p.active).length} active SKUs tracked
          </p>
        </Link>
      </div>

      {/* Main Analytics Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* 6-Month Revenue vs Collections */}
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-navy-900">
                Booked Orders vs. Collections (6 Months)
              </h2>
              <p className="text-xs text-[#64657e]">
                Aggregated directly from PostgreSQL orders and payment records
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-[#64657e]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-lavender-600" />
                Orders
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                Collected
              </span>
            </div>
          </div>

          <div className="grid h-52 grid-cols-6 items-end gap-3 pt-4">
            {monthlyTrend.map((m) => (
              <div
                key={m.key}
                className="flex h-full flex-col items-center justify-end gap-2"
              >
                <div className="flex h-36 w-full items-end justify-center gap-1.5">
                  <div
                    title={`Orders: ${formatCurrency(m.orders, currency)}`}
                    style={{
                      height: `${Math.max(m.orders > 0 ? 8 : 3, m.orderPct)}%`,
                    }}
                    className={`w-4 rounded-t-md transition-all sm:w-5 ${
                      m.orders > 0 ? 'bg-lavender-600' : 'bg-[#eeeef7]'
                    }`}
                  />
                  <div
                    title={`Collected: ${formatCurrency(m.collected, currency)}`}
                    style={{
                      height: `${Math.max(m.collected > 0 ? 8 : 3, m.collectedPct)}%`,
                    }}
                    className={`w-4 rounded-t-md transition-all sm:w-5 ${
                      m.collected > 0 ? 'bg-emerald-500' : 'bg-[#eeeef7]'
                    }`}
                  />
                </div>
                <div className="text-center">
                  <p className="text-xs font-medium text-navy-900">{m.label}</p>
                  <p className="text-[10px] tabular-nums text-[#8a8ba6]">
                    {m.orders > 0
                      ? formatCompactCurrency(m.orders, currency)
                      : '—'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Pipeline Funnel */}
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-navy-900">
              Pipeline Stages
            </h2>
            <Link
              href="/pipeline"
              className="inline-flex items-center gap-1 text-xs font-semibold text-lavender-700 hover:underline"
            >
              Board <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {stageBreakdown.map((item) => (
              <div key={item.stage} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <LeadStageBadge stage={item.stage} />
                    <span className="font-medium text-[#52536b]">
                      {item.count}
                    </span>
                  </div>
                  <span className="tabular-nums font-semibold text-navy-900">
                    {formatCurrency(item.value, currency)}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#f1f0fa]">
                  <div
                    style={{ width: `${item.widthPct}%` }}
                    className="h-full rounded-full bg-lavender-500 transition-all"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Operations Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Follow-up Tasks */}
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-navy-900">
              <ClipboardList className="h-4 w-4 text-lavender-600" />
              Follow-Up Tasks
            </h2>
            <Link
              href="/leads"
              className="text-xs font-semibold text-lavender-700 hover:underline"
            >
              View Leads
            </Link>
          </div>
          {upcomingTasks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#dcdbf3] py-8 text-center text-xs text-[#8a8ba6]">
              No open follow-up tasks due in the next 7 days.
            </p>
          ) : (
            <div className="space-y-2">
              {upcomingTasks.map((task) => {
                const lead = leadMap.get(task.leadId);
                const overdue = isDateBefore(task.dueDate, today);
                return (
                  <div
                    key={task.id}
                    className="flex items-start gap-2.5 rounded-xl border border-[#ececf7] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => toggleFollowUpTask(task.id)}
                      aria-label={`Mark ${task.title} complete`}
                      className="mt-0.5 text-[#8a8ba6] hover:text-emerald-600"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-navy-900">
                        {task.title}
                      </p>
                      <p className="truncate text-[11px] text-[#64657e]">
                        {lead?.company || lead?.name || 'Lead'} ·{' '}
                        <span
                          className={
                            overdue ? 'font-semibold text-rose-600' : ''
                          }
                        >
                          {formatDate(task.dueDate)}
                        </span>
                      </p>
                    </div>
                    <PriorityBadge priority={task.priority} />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Automation Alerts */}
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-navy-900">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Automation Signals ({automationAlerts.length})
            </h2>
            <Link
              href="/settings?tab=automation"
              className="text-xs font-semibold text-lavender-700 hover:underline"
            >
              Configure
            </Link>
          </div>
          {automationAlerts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#dcdbf3] py-8 text-center text-xs text-[#8a8ba6]">
              No active SLA, low-stock, or overdue invoice signals right now.
            </p>
          ) : (
            <div className="space-y-2">
              {automationAlerts.slice(0, 6).map((alert) => (
                <Link
                  key={alert.id}
                  href={alert.route}
                  className="block rounded-xl border border-[#ececf7] px-3 py-2.5 transition hover:border-lavender-300 hover:bg-lavender-50/30"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-navy-900">
                      {alert.title}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        alert.severity === 'critical'
                          ? 'bg-rose-50 text-rose-700'
                          : alert.severity === 'warning'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-lavender-50 text-lavender-700'
                      }`}
                    >
                      {alert.severity}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-[#64657e]">
                    {alert.description}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Quick Actions & Recent Activity */}
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-navy-900">
              <Activity className="h-4 w-4 text-lavender-600" />
              Recent Activity
            </h2>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2">
            <Link
              href="/leads?new=1"
              className="flex items-center gap-1.5 rounded-xl border border-[#dfdef0] px-2.5 py-2 text-xs font-medium text-navy-900 hover:bg-lavender-50"
            >
              <UserPlus className="h-3.5 w-3.5 text-lavender-600" />
              Add Lead
            </Link>
            <Link
              href="/orders?new=1"
              className="flex items-center gap-1.5 rounded-xl border border-[#dfdef0] px-2.5 py-2 text-xs font-medium text-navy-900 hover:bg-lavender-50"
            >
              <Plus className="h-3.5 w-3.5 text-lavender-600" />
              Direct Order
            </Link>
          </div>

          {db.activities.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#dcdbf3] py-6 text-center text-xs text-[#8a8ba6]">
              Workspace activity timeline appears here as actions occur.
            </p>
          ) : (
            <div className="space-y-2.5">
              {db.activities.slice(0, 5).map((act) => (
                <div
                  key={act.id}
                  className="border-l-2 border-lavender-300 pl-3 text-xs"
                >
                  <p className="font-semibold text-navy-900">{act.title}</p>
                  <p className="line-clamp-1 text-[#64657e]">
                    {act.description}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#8a8ba6]">
                    {act.actor} · {formatDateTime(act.createdAt, timezone)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Schedule Modal */}
      <Modal
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        title="Upcoming Tasks & Receivables Schedule"
        subtitle={`Reference timezone: ${timezone}`}
        size="lg"
      >
        <div className="space-y-5">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
              Open Follow-Up Tasks
            </h3>
            {db.followUps.filter((t) => !t.completed).length === 0 ? (
              <p className="text-sm text-[#8a8ba6]">No open tasks scheduled.</p>
            ) : (
              <div className="space-y-2">
                {db.followUps
                  .filter((t) => !t.completed)
                  .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                  .slice(0, 12)
                  .map((task) => {
                    const lead = leadMap.get(task.leadId);
                    return (
                      <div
                        key={task.id}
                        className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3 py-2 text-sm"
                      >
                        <div>
                          <p className="font-medium text-navy-900">
                            {task.title}
                          </p>
                          <p className="text-xs text-[#64657e]">
                            {lead?.company || lead?.name || 'Lead'} · Owner:{' '}
                            {task.owner}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-navy-900">
                          {formatDate(task.dueDate)}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a8ba6]">
              Receivables Due Dates
            </h3>
            {upcomingInvoices.length === 0 ? (
              <p className="text-sm text-[#8a8ba6]">
                No unpaid invoices awaiting payment.
              </p>
            ) : (
              <div className="space-y-2">
                {upcomingInvoices.map((inv) => {
                  const cust = customerMap.get(inv.customerId);
                  const liveStatus = deriveInvoiceStatus(inv, today);
                  return (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between rounded-xl border border-[#ececf7] px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-medium text-navy-900">
                          {inv.invoiceNumber} —{' '}
                          {cust?.companyName || cust?.name}
                        </p>
                        <p className="text-xs text-[#64657e]">
                          Due {formatDate(inv.dueDate)} ·{' '}
                          {formatCurrency(inv.balanceDue, currency)}
                        </p>
                      </div>
                      <InvoiceStatusBadge status={liveStatus} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
