import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Boxes,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  CreditCard,
  DollarSign,
  FileSpreadsheet,
  Plus,
  Receipt,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge, PriorityBadge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { LEAD_STAGES, type Invoice, type LeadStage } from '../../types/erp';
import {
  addDaysISO,
  formatDate,
  formatDateTime,
  formatRelativeDayLabel,
  getPeriodStartISO,
  isDateBefore,
  isSameDayISO,
  parseLocalDate,
  todayISO,
  type DashboardPeriod,
} from '../../utils/date';
import {
  formatCompactCurrency,
  formatCurrency,
  formatNumber,
  formatPercent,
} from '../../utils/format';
import {
  isOpenLead,
  isProductLowStock,
} from '../automation/automationEngine';
import { deriveInvoiceStatus } from '../invoices/invoiceService';
import { RecordPaymentModal } from '../invoices/RecordPaymentModal';
import { LeadFormModal } from '../leads/LeadFormModal';
import { QuoteEditorModal } from '../quotes/QuoteEditorModal';
import { useErp } from '../store/useErp';

const PERIOD_LABELS: Record<DashboardPeriod, string> = {
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
  ytd: 'Year to Date',
  all: 'All Time',
};

const STAGE_BAR_COLORS: Record<LeadStage, string> = {
  New: 'bg-lavender-500',
  Contacted: 'bg-lavender-600',
  Qualified: 'bg-violet-500',
  Proposal: 'bg-amber-500',
  Negotiation: 'bg-orange-500',
  Won: 'bg-emerald-500',
  Lost: 'bg-rose-400',
};

export function DashboardPage() {
  const { db, automationAlerts, toggleFollowUpTask } = useErp();
  const navigate = useNavigate();

  const [period, setPeriod] = useState<DashboardPeriod>('30d');
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<
    string | null
  >(null);

  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [paymentPickerOpen, setPaymentPickerOpen] = useState(false);
  const [paymentTargetInvoice, setPaymentTargetInvoice] =
    useState<Invoice | null>(null);

  const today = todayISO();
  const periodStart = getPeriodStartISO(period);

  const periodOrders = useMemo(
    () =>
      db.orders.filter((o) => {
        if (o.status === 'Cancelled') return false;
        if (!periodStart) return true;
        return o.orderDate >= periodStart;
      }),
    [db.orders, periodStart],
  );

  const totalSales = useMemo(
    () => periodOrders.reduce((sum, o) => sum + o.total, 0),
    [periodOrders],
  );

  const openLeads = useMemo(() => db.leads.filter(isOpenLead), [db.leads]);

  const openPipelineValue = useMemo(
    () => openLeads.reduce((sum, l) => sum + l.estimatedValue, 0),
    [openLeads],
  );

  const newLeadsCount = useMemo(
    () =>
      db.leads.filter((l) => {
        if (l.archived) return false;
        if (l.status === 'New') return true;
        return periodStart ? l.createdAt.slice(0, 10) >= periodStart : false;
      }).length,
    [db.leads, periodStart],
  );

  const awaitingQuotes = useMemo(
    () => db.quotes.filter((q) => q.status === 'Sent'),
    [db.quotes],
  );

  const outstandingInvoices = useMemo(
    () =>
      db.invoices
        .map((inv) => ({
          ...inv,
          effectiveStatus: deriveInvoiceStatus(inv, today),
        }))
        .filter(
          (inv) =>
            inv.effectiveStatus !== 'Draft' && inv.effectiveStatus !== 'Paid',
        ),
    [db.invoices, today],
  );

  const outstandingBalance = useMemo(
    () => outstandingInvoices.reduce((sum, i) => sum + i.balanceDue, 0),
    [outstandingInvoices],
  );
  const overdueInvoiceCount = useMemo(
    () =>
      outstandingInvoices.filter((i) => i.effectiveStatus === 'Overdue')
        .length,
    [outstandingInvoices],
  );

  const lowStockProducts = useMemo(
    () => db.products.filter(isProductLowStock),
    [db.products],
  );

  const trendSeries = useMemo(() => {
    const buckets = new Map<
      string,
      { label: string; revenue: number; count: number }
    >();
    const sortedOrders = [...periodOrders].sort((a, b) =>
      a.orderDate.localeCompare(b.orderDate),
    );
    if (sortedOrders.length === 0) return [];

    const useMonthly = period === 'ytd' || period === 'all';
    for (const order of sortedOrders) {
      const key = useMonthly ? order.orderDate.slice(0, 7) : order.orderDate;
      const label = useMonthly
        ? new Date(`${key}-01T00:00:00`).toLocaleDateString('en-US', {
            month: 'short',
          })
        : parseLocalDate(key).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
          });
      const curr = buckets.get(key) ?? { label, revenue: 0, count: 0 };
      curr.revenue += order.total;
      curr.count += 1;
      buckets.set(key, curr);
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => ({ key, ...val }));
  }, [period, periodOrders]);

  const maxTrendRevenue = useMemo(
    () => Math.max(100, ...trendSeries.map((b) => b.revenue)),
    [trendSeries],
  );

  const pipelineByStage = useMemo(() => {
    const activeLeads = db.leads.filter((l) => !l.archived);
    const maxStageValue = Math.max(
      1,
      ...LEAD_STAGES.map((stage) =>
        activeLeads
          .filter((l) => l.status === stage)
          .reduce((s, l) => s + l.estimatedValue, 0),
      ),
    );
    return LEAD_STAGES.map((stage) => {
      const items = activeLeads.filter((l) => l.status === stage);
      const value = items.reduce((s, l) => s + l.estimatedValue, 0);
      return {
        stage,
        count: items.length,
        value,
        widthPct: Math.max(value > 0 ? 7 : 0, (value / maxStageValue) * 100),
      };
    });
  }, [db.leads]);

  const dueAndOverdueTasks = useMemo(() => {
    return db.followUps
      .filter((t) => {
        if (t.completed) return false;
        const lead = db.leads.find((l) => l.id === t.leadId);
        if (!lead || !isOpenLead(lead)) return false;
        return isDateBefore(t.dueDate, today) || isSameDayISO(t.dueDate, today);
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [db.followUps, db.leads, today]);

  // Calendar 7-day strip centered near today
  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => {
      const iso = addDaysISO(today, idx - 1);
      const dt = parseLocalDate(iso);
      return {
        iso,
        dow: dt.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: dt.getDate(),
        isToday: iso === today,
      };
    });
  }, [today]);

  const upcomingSalesEvents = useMemo(() => {
    const events: Array<{
      id: string;
      date: string;
      kind: 'Follow-up' | 'Expected Close' | 'Quote Expiry' | 'Invoice Due';
      title: string;
      meta: string;
      route: string;
    }> = [];

    for (const task of db.followUps) {
      if (task.completed) continue;
      const lead = db.leads.find((l) => l.id === task.leadId);
      if (!lead || !isOpenLead(lead)) continue;
      events.push({
        id: `ev-task-${task.id}`,
        date: task.dueDate,
        kind: 'Follow-up',
        title: task.title,
        meta: `${lead.company} • ${task.owner}`,
        route: `/leads?leadId=${lead.id}`,
      });
    }

    for (const lead of openLeads) {
      if (lead.expectedCloseDate >= today) {
        events.push({
          id: `ev-close-${lead.id}`,
          date: lead.expectedCloseDate,
          kind: 'Expected Close',
          title: `${lead.company} target close`,
          meta: `${formatCurrency(lead.estimatedValue)} • ${lead.owner}`,
          route: `/pipeline?leadId=${lead.id}`,
        });
      }
    }

    for (const quote of db.quotes) {
      if (quote.status === 'Sent' || quote.status === 'Draft') {
        events.push({
          id: `ev-qt-${quote.id}`,
          date: quote.expiryDate,
          kind: 'Quote Expiry',
          title: `${quote.quoteNumber} expires`,
          meta: `${formatCurrency(quote.total)} • ${quote.owner}`,
          route: `/quotes?quoteId=${quote.id}`,
        });
      }
    }

    for (const inv of outstandingInvoices) {
      events.push({
        id: `ev-inv-${inv.id}`,
        date: inv.dueDate,
        kind: 'Invoice Due',
        title: `${inv.invoiceNumber} payment due`,
        meta: `${formatCurrency(inv.balanceDue)} balance`,
        route: `/invoices?invoiceId=${inv.id}`,
      });
    }

    const sorted = events.sort((a, b) => a.date.localeCompare(b.date));
    if (selectedCalendarDate) {
      return sorted.filter((ev) => ev.date === selectedCalendarDate);
    }
    return sorted.filter((ev) => ev.date >= addDaysISO(today, -3)).slice(0, 5);
  }, [
    db.followUps,
    db.leads,
    db.quotes,
    openLeads,
    outstandingInvoices,
    selectedCalendarDate,
    today,
  ]);

  // Mini ring indicators for Sales Performance card
  const quoteAcceptanceRate = useMemo(() => {
    const decided = db.quotes.filter(
      (q) =>
        q.status === 'Accepted' ||
        q.status === 'Rejected' ||
        q.status === 'Expired',
    );
    const accepted = db.quotes.filter((q) => q.status === 'Accepted');
    return decided.length > 0 ? (accepted.length / decided.length) * 100 : 0;
  }, [db.quotes]);

  const invoiceCollectionRate = useMemo(() => {
    const issued = db.invoices.filter((i) => i.status !== 'Draft');
    const totalBilled = issued.reduce((s, i) => s + i.total, 0);
    const totalPaid = issued.reduce((s, i) => s + i.amountPaid, 0);
    return totalBilled > 0 ? (totalPaid / totalBilled) * 100 : 0;
  }, [db.invoices]);

  const monthHeading = parseLocalDate(today).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const handleOpenRecordPayment = () => {
    if (outstandingInvoices.length === 1) {
      setPaymentTargetInvoice(outstandingInvoices[0]);
    } else {
      setPaymentPickerOpen(true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Friendly Welcome & Quick Actions Strip */}
      <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        <div className="flex flex-col justify-between xl:col-span-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lavender-50 px-3 py-1 text-xs font-semibold text-lavender-700 ring-1 ring-lavender-200/80">
                Wholesale Sales Desk
              </span>
              <span className="text-xs text-[#7b7c95]">
                {formatDate(today)}
              </span>
            </div>
            <h1 className="mt-3 text-2xl leading-tight font-bold tracking-tight text-navy-900 sm:text-3xl">
              Welcome back, {db.settings.currentUser}
            </h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#64657e]">
              Today&apos;s sales priorities: {dueAndOverdueTasks.length}{' '}
              follow-up{dueAndOverdueTasks.length === 1 ? '' : 's'} due or
              overdue, {awaitingQuotes.length} quote
              {awaitingQuotes.length === 1 ? '' : 's'} awaiting approval, and{' '}
              {lowStockProducts.length} SKU
              {lowStockProducts.length === 1 ? '' : 's'} at or below reorder
              level.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="dash-period"
              className="text-xs font-semibold text-[#64657e]"
            >
              Period:
            </label>
            <select
              id="dash-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value as DashboardPeriod)}
              className="rounded-xl border border-[#e3e2f4] bg-lavender-50/70 px-3 py-1.5 text-xs font-semibold text-navy-900 focus:border-lavender-500 focus:outline-hidden"
            >
              {(Object.keys(PERIOD_LABELS) as DashboardPeriod[]).map((key) => (
                <option key={key} value={key}>
                  {PERIOD_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Reference-inspired Quick Action Bento Tiles */}
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 xl:col-span-7">
          <button
            type="button"
            onClick={() => setLeadModalOpen(true)}
            className="group flex flex-col items-center justify-center rounded-2xl border border-dashed border-lavender-300 bg-lavender-50/70 p-4 text-center transition hover:border-lavender-500 hover:bg-lavender-100/70"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-600 text-white shadow-sm transition group-hover:scale-105">
              <Plus className="h-5 w-5" />
            </span>
            <span className="mt-3 text-sm font-semibold text-navy-900">
              Add lead
            </span>
            <span className="mt-0.5 text-xs text-[#64657e]">
              Capture new inquiry
            </span>
          </button>

          <button
            type="button"
            onClick={() => setQuoteModalOpen(true)}
            className="group flex flex-col items-start justify-between rounded-2xl border border-[#ececf7] bg-white p-4 text-left shadow-[0_10px_28px_-18px_rgba(79,70,229,0.28)] transition hover:-translate-y-0.5 hover:border-lavender-300"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-50 text-lavender-600">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="mt-3">
              <p className="text-sm font-semibold text-navy-900">
                Create quote
              </p>
              <p className="mt-0.5 text-xs text-[#64657e]">
                {awaitingQuotes.length} sent awaiting reply
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleOpenRecordPayment}
            className="group flex flex-col items-start justify-between rounded-2xl border border-[#ececf7] bg-white p-4 text-left shadow-[0_10px_28px_-18px_rgba(79,70,229,0.28)] transition hover:-translate-y-0.5 hover:border-lavender-300"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <CreditCard className="h-5 w-5" />
            </span>
            <div className="mt-3">
              <p className="text-sm font-semibold text-navy-900">
                Record payment
              </p>
              <p className="mt-0.5 text-xs text-[#64657e]">
                {outstandingInvoices.length} open invoices
              </p>
            </div>
          </button>

          <Link
            to="/inventory?filter=low"
            className="group flex flex-col items-start justify-between rounded-2xl border border-[#ececf7] bg-white p-4 text-left shadow-[0_10px_28px_-18px_rgba(79,70,229,0.28)] transition hover:-translate-y-0.5 hover:border-lavender-300"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Boxes className="h-5 w-5" />
            </span>
            <div className="mt-3">
              <p className="text-sm font-semibold text-navy-900">
                Stock check
              </p>
              <p className="mt-0.5 text-xs text-[#64657e]">
                {lowStockProducts.length} low-stock alerts
              </p>
            </div>
          </Link>
        </div>
      </div>

      {/* Row 2: 4 Core KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to="/orders"
          className="rounded-2xl border border-[#ececf7] bg-white p-4 shadow-[0_8px_24px_-18px_rgba(79,70,229,0.22)] transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-[#64657e] uppercase">
              Total Sales ({PERIOD_LABELS[period]})
            </span>
            <span className="rounded-xl bg-lavender-50 p-2 text-lavender-600">
              <DollarSign className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-navy-900 tabular-nums">
            {formatCurrency(totalSales)}
          </p>
          <p className="mt-1 text-xs text-[#64657e] tabular-nums">
            {formatNumber(periodOrders.length)} active order
            {periodOrders.length === 1 ? '' : 's'} in period
          </p>
        </Link>

        <Link
          to="/pipeline"
          className="rounded-2xl border border-[#ececf7] bg-white p-4 shadow-[0_8px_24px_-18px_rgba(79,70,229,0.22)] transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-[#64657e] uppercase">
              Open Pipeline
            </span>
            <span className="rounded-xl bg-violet-50 p-2 text-violet-700">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-navy-900 tabular-nums">
            {formatCurrency(openPipelineValue)}
          </p>
          <p className="mt-1 text-xs text-[#64657e] tabular-nums">
            {openLeads.length} active opportunit
            {openLeads.length === 1 ? 'y' : 'ies'}
          </p>
        </Link>

        <Link
          to="/leads"
          className="rounded-2xl border border-[#ececf7] bg-white p-4 shadow-[0_8px_24px_-18px_rgba(79,70,229,0.22)] transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-[#64657e] uppercase">
              New Leads
            </span>
            <span className="rounded-xl bg-lavender-50 p-2 text-lavender-700">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-navy-900 tabular-nums">
            {formatNumber(newLeadsCount)}
          </p>
          <p className="mt-1 text-xs text-[#64657e]">
            In New stage or added this period
          </p>
        </Link>

        <Link
          to="/invoices"
          className="rounded-2xl border border-[#ececf7] bg-white p-4 shadow-[0_8px_24px_-18px_rgba(79,70,229,0.22)] transition hover:border-lavender-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-[#64657e] uppercase">
              Outstanding Invoices
            </span>
            <span
              className={`rounded-xl p-2 ${
                overdueInvoiceCount > 0
                  ? 'bg-rose-50 text-rose-600'
                  : 'bg-lavender-50 text-lavender-600'
              }`}
            >
              <Receipt className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-navy-900 tabular-nums">
            {formatCurrency(outstandingBalance)}
          </p>
          <p className="mt-1 text-xs text-[#64657e] tabular-nums">
            {outstandingInvoices.length} unpaid/partial
            {overdueInvoiceCount > 0 && (
              <span className="ml-1.5 font-semibold text-rose-600">
                • {overdueInvoiceCount} overdue
              </span>
            )}
          </p>
        </Link>
      </div>

      {/* Row 3: Middle Bento (Notifications/Activity | Follow-ups Due Today | Upcoming Sales Calendar) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Notifications & Recent Activity */}
        <section className="flex flex-col rounded-2xl border border-[#ececf7] bg-[#fafafe] p-5 shadow-[0_10px_28px_-20px_rgba(79,70,229,0.2)] lg:col-span-4">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-lavender-600" />
              <h2 className="text-base font-semibold text-navy-900">
                Notifications &amp; Activity
              </h2>
            </div>
            <Link
              to="/settings"
              className="text-xs font-medium text-[#64657e] hover:text-lavender-700"
            >
              Rules ({automationAlerts.length})
            </Link>
          </div>

          <div className="flex-1 space-y-2.5">
            {automationAlerts.slice(0, 2).map((alert) => (
              <button
                key={alert.id}
                type="button"
                onClick={() => navigate(alert.route)}
                className="w-full rounded-2xl border border-[#ececf7] bg-white p-3.5 text-left shadow-[0_8px_20px_-14px_rgba(79,70,229,0.22)] transition hover:border-lavender-300"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-navy-900">
                    {alert.title}
                  </span>
                  <Badge
                    tone={
                      alert.severity === 'critical'
                        ? 'rose'
                        : alert.severity === 'warning'
                          ? 'amber'
                          : 'lavender'
                    }
                  >
                    {alert.audience}
                  </Badge>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-[#64657e]">
                  {alert.description}
                </p>
              </button>
            ))}

            {db.activities.slice(0, 3).map((act) => (
              <div
                key={act.id}
                className="rounded-2xl border border-[#ececf7] bg-white p-3.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-navy-900">
                    {act.title}
                  </p>
                  <span className="shrink-0 text-[10px] text-[#8a8ba6] tabular-nums">
                    {formatDateTime(act.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#64657e]">
                  {act.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Follow-ups Due Today */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#ececf7] bg-white p-5 shadow-[0_10px_28px_-20px_rgba(79,70,229,0.2)] lg:col-span-4">
          <div>
            <div className="mb-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-lavender-600" />
                <h2 className="text-base font-semibold text-navy-900">
                  Follow-ups Due Today
                </h2>
              </div>
              <Link
                to="/leads"
                className="text-xs font-medium text-[#64657e] hover:text-lavender-700"
              >
                All leads
              </Link>
            </div>

            {dueAndOverdueTasks.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#dcdbf0] bg-lavender-50/40 px-4 py-8 text-center">
                <CheckCircle2 className="mx-auto mb-1.5 h-5 w-5 text-emerald-600" />
                <p className="text-sm font-semibold text-navy-900">
                  All caught up
                </p>
                <p className="mt-0.5 text-xs text-[#64657e]">
                  No due or overdue follow-up tasks.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {dueAndOverdueTasks.slice(0, 4).map((task) => {
                  const lead = db.leads.find((l) => l.id === task.leadId);
                  const overdue = isDateBefore(task.dueDate, today);
                  return (
                    <li
                      key={task.id}
                      className="rounded-2xl border border-[#ececf7] bg-[#fafafe] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => toggleFollowUpTask(task.id)}
                            aria-label={`Mark "${task.title}" complete`}
                            className="mt-0.5 text-[#8c8da8] transition hover:text-emerald-600"
                          >
                            <Circle className="h-4 w-4" />
                          </button>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-navy-900">
                              {task.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#64657e]">
                              {lead && (
                                <Link
                                  to={`/leads?leadId=${lead.id}`}
                                  className="font-semibold text-lavender-700 hover:underline"
                                >
                                  {lead.company}
                                </Link>
                              )}
                              <span>• {task.owner}</span>
                            </div>
                          </div>
                        </div>
                        <PriorityBadge priority={task.priority} />
                      </div>
                      <div className="mt-2 flex items-center justify-between pl-6">
                        <Badge tone={overdue ? 'rose' : 'lavender'}>
                          {formatRelativeDayLabel(task.dueDate, today)}
                        </Badge>
                        <span className="text-[11px] text-[#8a8ba6] tabular-nums">
                          {formatDate(task.dueDate)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => setLeadModalOpen(true)}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lavender-50 px-3 py-2.5 text-xs font-semibold text-lavender-700 transition hover:bg-lavender-100"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add new lead &amp; follow-up
          </button>
        </section>

        {/* Upcoming Sales Calendar */}
        <section className="flex flex-col rounded-2xl border border-[#ececf7] bg-white p-5 shadow-[0_10px_28px_-20px_rgba(79,70,229,0.2)] lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-lavender-600" />
              <h2 className="text-base font-semibold text-navy-900">
                {monthHeading}
              </h2>
            </div>
            {selectedCalendarDate && (
              <button
                type="button"
                onClick={() => setSelectedCalendarDate(null)}
                className="text-xs font-medium text-lavender-700 hover:underline"
              >
                Show all upcoming
              </button>
            )}
          </div>

          {/* 7-day Week Strip */}
          <div className="mb-4 grid grid-cols-7 gap-1 rounded-2xl bg-[#f8f8fe] p-2">
            {weekDays.map((day) => {
              const isSelected =
                selectedCalendarDate === day.iso ||
                (!selectedCalendarDate && day.isToday);
              return (
                <button
                  key={day.iso}
                  type="button"
                  onClick={() =>
                    setSelectedCalendarDate(
                      selectedCalendarDate === day.iso ? null : day.iso,
                    )
                  }
                  className="flex flex-col items-center gap-1 rounded-xl py-1.5 text-center transition hover:bg-white"
                >
                  <span className="text-[10px] font-medium text-[#7b7c95]">
                    {day.dow}
                  </span>
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                      isSelected
                        ? 'bg-lavender-600 text-white shadow-xs'
                        : 'text-navy-900'
                    }`}
                  >
                    {day.dayNum}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scheduled Milestones */}
          {upcomingSalesEvents.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#64657e]">
              No sales milestones scheduled on this date.
            </p>
          ) : (
            <div className="space-y-2.5">
              {upcomingSalesEvents.map((ev) => (
                <Link
                  key={ev.id}
                  to={ev.route}
                  className="block rounded-xl border border-dashed border-[#e2e1f3] px-3 py-2.5 transition hover:border-lavender-400 hover:bg-lavender-50/40"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#7b7c95] tabular-nums">
                    <span>{formatDate(ev.date)}</span>
                    <Badge
                      tone={
                        ev.kind === 'Invoice Due'
                          ? 'amber'
                          : ev.kind === 'Quote Expiry'
                            ? 'violet'
                            : 'lavender'
                      }
                    >
                      {ev.kind}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-xs font-semibold text-navy-900">
                    {ev.title}
                  </p>
                  <p className="truncate text-[11px] text-[#64657e]">
                    {ev.meta}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Bottom Bento (Pipeline by Stage | Low-Stock Highlight Card | Sales Performance Chart) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Pipeline by Stage */}
        <section className="rounded-2xl border border-[#ececf7] bg-white p-5 shadow-[0_10px_28px_-20px_rgba(79,70,229,0.2)] lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-navy-900">
                Pipeline by Stage
              </h2>
              <p className="text-xs text-[#64657e]">
                Active opportunity count &amp; value per stage
              </p>
            </div>
            <Link
              to="/pipeline"
              className="inline-flex items-center gap-1 rounded-xl bg-lavender-50 px-2.5 py-1.5 text-xs font-semibold text-lavender-700 hover:bg-lavender-100"
            >
              Board <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-3">
            {pipelineByStage.map((row) => (
              <button
                key={row.stage}
                type="button"
                onClick={() => navigate(`/leads?stage=${row.stage}`)}
                className="group block w-full text-left"
              >
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-navy-900 group-hover:text-lavender-700">
                    {row.stage}
                  </span>
                  <span className="text-[#64657e] tabular-nums">
                    {row.count} deal{row.count === 1 ? '' : 's'} •{' '}
                    <strong className="font-semibold text-navy-900">
                      {formatCurrency(row.value)}
                    </strong>
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-lavender-50">
                  <div
                    className={`h-full rounded-full transition-all ${STAGE_BAR_COLORS[row.stage]}`}
                    style={{ width: `${row.widthPct}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Low-Stock Products Card (Lavender Accent Card matching reference's center highlight card) */}
        <section className="flex flex-col justify-between rounded-2xl bg-gradient-to-b from-[#6965ed] to-[#5651db] p-5 text-white shadow-[0_18px_36px_-18px_rgba(99,96,234,0.7)] lg:col-span-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-200" />
                <h2 className="text-base font-semibold text-white">
                  Low-Stock Alerts
                </h2>
              </div>
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold tabular-nums">
                {lowStockProducts.length}
              </span>
            </div>
            <p className="mt-1 text-xs text-white/80">
              SKUs at or below reorder threshold
            </p>

            {lowStockProducts.length === 0 ? (
              <div className="mt-5 rounded-xl bg-white/15 p-4 text-xs text-white">
                All active products have healthy stock levels above reorder
                thresholds.
              </div>
            ) : (
              <ul className="mt-4 space-y-2">
                {lowStockProducts.slice(0, 4).map((prod) => (
                  <li
                    key={prod.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {prod.sku}
                      </p>
                      <p className="truncate text-[11px] text-white/80">
                        {prod.name}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                        prod.stockQuantity === 0
                          ? 'bg-rose-500 text-white'
                          : 'bg-amber-300 text-navy-900'
                      }`}
                    >
                      {prod.stockQuantity} / {prod.reorderLevel}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            to="/inventory?filter=low"
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-navy-900 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-navy-800"
          >
            Review Inventory
          </Link>
        </section>

        {/* Sales Performance Chart + Mini KPI Rings */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#ececf7] bg-white p-5 shadow-[0_10px_28px_-20px_rgba(79,70,229,0.2)] lg:col-span-4">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-navy-900">
                  Sales Performance
                </h2>
                <p className="text-xs text-[#64657e]">
                  {PERIOD_LABELS[period]} revenue trend
                </p>
              </div>
              <Link
                to="/reports"
                className="text-xs font-semibold text-lavender-700 hover:underline"
              >
                Reports
              </Link>
            </div>

            {trendSeries.length === 0 ? (
              <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-[#dcdbf0] bg-[#fafafe] text-xs text-[#64657e]">
                No sales orders recorded in this period.
              </div>
            ) : (
              <div>
                <div className="h-36 w-full">
                  <svg
                    viewBox="0 0 400 135"
                    className="h-full w-full overflow-visible"
                    role="img"
                    aria-label="Sales revenue trend bar chart"
                  >
                    {[0, 0.5, 1].map((ratio) => {
                      const y = 108 - ratio * 88;
                      const val = maxTrendRevenue * ratio;
                      return (
                        <g key={ratio}>
                          <line
                            x1="44"
                            y1={y}
                            x2="392"
                            y2={y}
                            stroke="#ececf7"
                            strokeDasharray={ratio === 0 ? undefined : '3 3'}
                          />
                          <text
                            x="38"
                            y={y + 3}
                            textAnchor="end"
                            className="fill-[#8a8ba6] text-[9px] tabular-nums"
                          >
                            {formatCompactCurrency(val)}
                          </text>
                        </g>
                      );
                    })}

                    {trendSeries.map((pt, idx) => {
                      const plotWidth = 342;
                      const step = plotWidth / trendSeries.length;
                      const barWidth = Math.min(28, Math.max(10, step * 0.56));
                      const x = 48 + idx * step + (step - barWidth) / 2;
                      const barHeight = Math.max(
                        4,
                        (pt.revenue / maxTrendRevenue) * 88,
                      );
                      const y = 108 - barHeight;
                      const isHovered = hoveredBarIdx === idx;
                      return (
                        <g
                          key={pt.key}
                          onMouseEnter={() => setHoveredBarIdx(idx)}
                          onMouseLeave={() => setHoveredBarIdx(null)}
                          className="cursor-pointer"
                        >
                          <rect
                            x={x}
                            y={y}
                            width={barWidth}
                            height={barHeight}
                            rx="5"
                            fill={isHovered ? '#423fb0' : '#6360ea'}
                          />
                          {(trendSeries.length <= 6 || idx % 2 === 0) && (
                            <text
                              x={x + barWidth / 2}
                              y="124"
                              textAnchor="middle"
                              className="fill-[#7b7c95] text-[9px]"
                            >
                              {pt.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {hoveredBarIdx !== null && trendSeries[hoveredBarIdx] && (
                  <div className="mt-1 flex items-center justify-between rounded-xl bg-lavender-50 px-3 py-1.5 text-xs text-navy-900">
                    <span className="font-semibold">
                      {trendSeries[hoveredBarIdx].label}
                    </span>
                    <span className="tabular-nums">
                      {formatCurrency(trendSeries[hoveredBarIdx].revenue)} (
                      {trendSeries[hoveredBarIdx].count} ord.)
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Mini Circular Metric Cards */}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="flex items-center gap-2.5 rounded-2xl border border-[#ececf7] bg-[#fafafe] p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-emerald-500 bg-white text-[11px] font-bold text-emerald-700 tabular-nums">
                {Math.round(quoteAcceptanceRate)}%
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-navy-900">
                  Quote Win
                </p>
                <p className="truncate text-[11px] text-[#64657e]">
                  {formatPercent(quoteAcceptanceRate, 0)} accepted
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-2xl border border-[#ececf7] bg-[#fafafe] p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-lavender-600 bg-white text-[11px] font-bold text-lavender-700 tabular-nums">
                {Math.round(invoiceCollectionRate)}%
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-navy-900">
                  Collected
                </p>
                <p className="truncate text-[11px] text-[#64657e]">
                  {formatPercent(invoiceCollectionRate, 0)} billed
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Dashboard Quick Action Modals */}
      <LeadFormModal
        open={leadModalOpen}
        onClose={() => setLeadModalOpen(false)}
      />

      <QuoteEditorModal
        open={quoteModalOpen}
        onClose={() => setQuoteModalOpen(false)}
      />

      <Modal
        open={paymentPickerOpen}
        onClose={() => setPaymentPickerOpen(false)}
        title="Select Open Invoice to Record Payment"
        subtitle="Choose an unpaid, partially paid, or overdue invoice."
        size="md"
      >
        {outstandingInvoices.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#64657e]">
            All issued invoices are paid in full.
          </p>
        ) : (
          <div className="divide-y divide-[#ececf7] rounded-xl border border-[#ececf7]">
            {outstandingInvoices.map((inv) => {
              const cust = db.customers.find((c) => c.id === inv.customerId);
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => {
                    setPaymentPickerOpen(false);
                    setPaymentTargetInvoice(inv);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-lavender-50/70"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold text-lavender-700">
                      {inv.invoiceNumber}
                    </p>
                    <p className="text-sm font-medium text-navy-900">
                      {cust?.companyName || cust?.name}
                    </p>
                    <p className="text-xs text-[#64657e]">
                      Due {formatDate(inv.dueDate)} • {inv.effectiveStatus}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-sm font-semibold text-navy-900">
                      {formatCurrency(inv.balanceDue)}
                    </p>
                    <p className="text-[11px] text-lavender-700">Record &rarr;</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Modal>

      <RecordPaymentModal
        open={Boolean(paymentTargetInvoice)}
        onClose={() => setPaymentTargetInvoice(null)}
        invoice={paymentTargetInvoice}
      />
    </div>
  );
}
