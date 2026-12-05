'use client';

import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import React from 'react';

export function formatNumber(val: number | undefined | null): string {
  const num = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(num);
}

export function formatCurrency(val: number | undefined | null, currency = 'USD'): string {
  const num = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${formatNumber(num)}`;
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminStatusBadge({ value }: { value: string }) {
  const upper = value.toUpperCase();
  let classes = 'border-slate-200 bg-slate-100 text-slate-700';

  if (
    ['ACTIVE', 'ENABLED', 'SUCCESS', 'POSTED', 'PAID', 'UP', 'ENTERPRISE', 'TRUE'].includes(upper)
  ) {
    classes = 'border-emerald-200 bg-emerald-50 text-emerald-800';
  } else if (['TRIAL', 'ISSUED', 'PARTIALLY_PAID', 'PENDING', 'GROWTH', 'DRAFT'].includes(upper)) {
    classes = 'border-amber-200 bg-amber-50 text-amber-800';
  } else if (
    ['SUSPENDED', 'LOCKED', 'DENIED', 'FAILURE', 'DOWN', 'VOIDED', 'DISABLED'].includes(upper)
  ) {
    classes = 'border-rose-200 bg-rose-50 text-rose-800';
  } else if (['PENDING_VERIFICATION', 'ARCHIVED', 'REVERSED', 'STARTER'].includes(upper)) {
    classes = 'border-slate-300 bg-slate-100 text-slate-700';
  }

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${classes}`}
    >
      {upper}
    </span>
  );
}

export function AdminKpiCard({
  label,
  value,
  subtext,
  icon,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  subtext?: string;
  icon?: React.ReactNode;
  tone?: 'neutral' | 'teal' | 'amber' | 'rose';
}) {
  const accentMap = {
    neutral: 'border-slate-200 bg-white',
    teal: 'border-teal-200/80 bg-white',
    amber: 'border-amber-200/80 bg-white',
    rose: 'border-rose-200/80 bg-white',
  };

  return (
    <div className={`rounded-xl border p-4 shadow-xs ${accentMap[tone]}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{value}</div>
      {subtext && <p className="mt-1 text-xs text-slate-500">{subtext}</p>}
    </div>
  );
}

export function AdminLoadingState({ label = 'Loading live platform telemetry...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-14 text-center">
      <RefreshCw className="h-5 w-5 animate-spin text-teal-600" />
      <p className="mt-3 text-sm font-medium text-slate-700">{label}</p>
    </div>
  );
}

export function AdminEmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <Inbox className="h-6 w-6 text-slate-400" />
      <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1 max-w-md text-xs text-slate-500">{description}</p>
    </div>
  );
}

export function AdminErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
    >
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
        <span className="font-medium">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-medium text-rose-900 hover:bg-rose-100"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}

export function AdminRevenueTrendChart({
  series,
}: {
  series: Array<{ date: string; invoiced: number; pos: number; travel: number }>;
}) {
  if (series.length === 0) {
    return (
      <AdminEmptyState
        title="No Revenue Transactions Recorded Yet"
        description="Sales invoices, retail POS receipts, and travel bookings will automatically populate this cross-tenant chart once real transactions exist."
      />
    );
  }

  const maxVal = Math.max(
    1,
    ...series.map((d) => d.invoiced + d.pos + d.travel),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" /> Sales Invoices
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-slate-700" /> Retail POS
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" /> Travel Bookings
        </span>
      </div>

      <div className="flex items-end gap-2 overflow-x-auto pb-1">
        {series.map((point) => {
          const total = point.invoiced + point.pos + point.travel;
          const heightPct = Math.max(6, Math.round((total / maxVal) * 100));
          const invPct = total > 0 ? Math.round((point.invoiced / total) * 100) : 0;
          const posPct = total > 0 ? Math.round((point.pos / total) * 100) : 0;
          const travelPct = Math.max(0, 100 - invPct - posPct);

          return (
            <div key={point.date} className="flex min-w-[44px] flex-1 flex-col items-center gap-1.5">
              <div className="flex h-36 w-full max-w-[34px] items-end rounded-md bg-slate-100 p-1">
                <div
                  className="flex w-full flex-col-reverse overflow-hidden rounded-xs"
                  style={{ height: `${heightPct}%` }}
                  title={`${point.date}: ${formatCurrency(total)}`}
                >
                  {invPct > 0 && <div className="w-full bg-teal-600" style={{ height: `${invPct}%` }} />}
                  {posPct > 0 && <div className="w-full bg-slate-700" style={{ height: `${posPct}%` }} />}
                  {travelPct > 0 && (
                    <div className="w-full bg-amber-500" style={{ height: `${travelPct}%` }} />
                  )}
                </div>
              </div>
              <span className="font-mono text-[10px] text-slate-500">{point.date.slice(5)}</span>
              <span className="text-[10px] font-medium text-slate-700">
                {formatNumber(Math.round(total))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AdminDistributionBars({
  rows,
}: {
  rows: Array<{ label: string; count: number; colorClass: string }>;
}) {
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  if (total === 0) {
    return <p className="text-xs text-slate-500">No records in this distribution yet.</p>;
  }

  return (
    <div className="space-y-2.5">
      {rows.map((row) => {
        const pct = Math.round((row.count / total) * 100);
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">{row.label}</span>
              <span className="font-mono text-slate-600">
                {row.count} ({pct}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${row.colorClass}`}
                style={{ width: `${Math.max(pct, row.count > 0 ? 4 : 0)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
