const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND',
]);

export function getCurrencyFractionDigits(currency: string = 'USD'): number {
  const code = (currency || 'USD').trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

export function formatCurrency(
  value: number,
  currency: string = 'USD',
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const code = (currency || 'USD').trim().toUpperCase();
  const digits = getCurrencyFractionDigits(code);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(safe);
  } catch {
    return `${code} ${safe.toFixed(digits)}`;
  }
}

export function formatCompactCurrency(
  value: number,
  currency: string = 'USD',
): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) >= 1000) {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: (currency || 'USD').trim().toUpperCase(),
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(safe);
    } catch {
      return formatCurrency(safe, currency);
    }
  }
  return formatCurrency(safe, currency);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(Number.isFinite(value) ? value : 0);
}

export function formatPercent(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(decimals)}%`;
}

export function roundCurrency(value: number, currency: string = 'USD'): number {
  if (!Number.isFinite(value)) return 0;
  const digits = getCurrencyFractionDigits(currency);
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  const scaled = Number(`${abs}e${digits}`);
  const rounded = Math.round(scaled) / 10 ** digits;
  const result = sign * rounded;
  return Object.is(result, -0) ? 0 : result;
}

export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<unknown>>,
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return lines.join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
