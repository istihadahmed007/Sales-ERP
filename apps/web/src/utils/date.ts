export function toDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayISO(
  referenceDate: Date = new Date(),
  timezone?: string,
): string {
  if (timezone) {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const parts = formatter.formatToParts(referenceDate);
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Fall back to local date
    }
  }
  return toDateInputValue(referenceDate);
}

export function addDaysISO(baseDateISO: string, days: number): string {
  const [y, m, d] = baseDateISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return toDateInputValue(dt);
}

export function parseLocalDate(dateStr: string): Date {
  if (!dateStr) return new Date(NaN);
  const datePart = dateStr.slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function diffDaysBetween(fromDateStr: string, toDateStr: string): number {
  const from = parseLocalDate(fromDateStr);
  const to = parseLocalDate(toDateStr);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 0;
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((to.getTime() - from.getTime()) / msPerDay);
}

export function isDateBefore(dateStr: string, referenceISO: string): boolean {
  if (!dateStr) return false;
  return dateStr.slice(0, 10) < referenceISO.slice(0, 10);
}

export function isSameDayISO(dateStr: string, referenceISO: string): boolean {
  if (!dateStr) return false;
  return dateStr.slice(0, 10) === referenceISO.slice(0, 10);
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const dt = parseLocalDate(dateStr);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(
  isoStr: string | null | undefined,
  timezone?: string,
): string {
  if (!isoStr) return '—';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  try {
    return dt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(timezone ? { timeZone: timezone } : {}),
    });
  } catch {
    return dt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}

export function formatRelativeDayLabel(
  dateStr: string,
  todayStr: string = todayISO(),
): string {
  if (!dateStr) return 'Unscheduled';
  const delta = diffDaysBetween(todayStr, dateStr);
  if (delta === 0) return 'Today';
  if (delta === 1) return 'Tomorrow';
  if (delta === -1) return 'Yesterday';
  if (delta < -1) return `${Math.abs(delta)}d overdue`;
  return `In ${delta}d`;
}

export type DashboardPeriod = '7d' | '30d' | '90d' | 'ytd' | 'all';

export function getPeriodStartISO(
  period: DashboardPeriod,
  referenceDate: Date = new Date(),
  timezone?: string,
): string | null {
  const today = todayISO(referenceDate, timezone);
  switch (period) {
    case '7d':
      return addDaysISO(today, -6);
    case '30d':
      return addDaysISO(today, -29);
    case '90d':
      return addDaysISO(today, -89);
    case 'ytd':
      return `${today.slice(0, 4)}-01-01`;
    case 'all':
      return null;
  }
}

export function getDueDaysForTerms(terms: string): number {
  switch (terms) {
    case 'Due on Receipt':
      return 0;
    case 'Net 15':
      return 15;
    case 'Net 45':
      return 45;
    case 'Net 30':
    default:
      return 30;
  }
}
