export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null;
  const cleaned = email.trim().toLowerCase();
  if (!cleaned || !cleaned.includes('@')) return null;
  return cleaned;
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const hasLeadingPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D+/g, '');
  if (digits.length < 7) return null;
  return hasLeadingPlus ? `+${digits}` : digits;
}

export function getPhoneMatchVariants(
  phoneNormalized: string | null,
): string[] {
  if (!phoneNormalized) return [];
  const variants = new Set<string>([phoneNormalized]);
  const bareDigits = phoneNormalized.replace(/^\+/, '');
  variants.add(bareDigits);
  variants.add(`+${bareDigits}`);

  const nanp11 = /^1(\d{10})$/.exec(bareDigits);
  if (nanp11) {
    variants.add(nanp11[1]);
  } else if (/^\d{10}$/.test(bareDigits)) {
    variants.add(`1${bareDigits}`);
    variants.add(`+1${bareDigits}`);
  }
  return Array.from(variants);
}

export function roundCurrency(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round((safe + Number.EPSILON) * 100) / 100;
}

export function todayISOInTimezone(
  timezone: string = 'UTC',
  referenceDate: Date = new Date(),
): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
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
    // Fall back to UTC date string if an invalid IANA zone is provided.
  }
  return referenceDate.toISOString().slice(0, 10);
}

export function addDaysISO(baseDateISO: string, days: number): string {
  const [y, m, d] = baseDateISO.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function diffDaysBetween(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = toDateStr.slice(0, 10).split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const from = Date.UTC(fy, fm - 1, fd);
  const to = Date.UTC(ty, tm - 1, td);
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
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

export function formatMoneyWithCurrency(
  amount: number,
  currency: string = 'USD',
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${currency || 'USD'} ${safe.toFixed(2)}`;
  }
}

// Identifiable Northstar Wholesale Supply seeded demo fixtures (for defense-in-depth removal)
const SEEDED_COMPANY_NAMES = new Set([
  'northstar wholesale supply',
  'freshcart regional grocers',
  'midwest logistics & cold chain',
  'harbor bistro group',
  'summit hardware & supply',
  'oakridge hospitality inc.',
  'beacon medical clinics',
  'lakeside cafe collective',
  'metro print & packaging',
  'northshore deli markets',
  'riverstone catering co.',
  'pacific rim imports',
  'clearwater facilities',
  'heartland bakery supply',
  'prairie coffee roasters',
  'crestview retail partners',
  'silverline distributors',
]);

const SEEDED_EMAIL_DOMAINS = ['@northstarwholesale.example'];
const SEEDED_PRODUCT_SKUS = new Set([
  'PKG-101',
  'PKG-104',
  'PKG-112',
  'FS-201',
  'FS-208',
  'FS-215',
  'JAN-302',
  'JAN-310',
  'WH-405',
  'WH-418',
]);
const SEEDED_REPS = new Set([
  'maya lin',
  'jordan alvarez',
  'elena vance',
  'devon brooks',
]);

export function isIdentifiableSeedRecord(
  kind: 'customer' | 'lead' | 'product' | 'quote' | 'order' | 'invoice' | 'followup' | 'adjustment',
  record: Record<string, unknown>,
): boolean {
  const id = typeof record.id === 'string' ? record.id : '';
  const email = typeof record.email === 'string' ? record.email.trim().toLowerCase() : '';
  const sku = typeof record.sku === 'string' ? record.sku.trim().toUpperCase() : '';
  const company =
    typeof record.companyName === 'string'
      ? record.companyName.trim().toLowerCase()
      : typeof record.company === 'string'
        ? record.company.trim().toLowerCase()
        : '';

  if (SEEDED_EMAIL_DOMAINS.some((d) => email.endsWith(d))) {
    return true;
  }

  switch (kind) {
    case 'customer':
      return /^cust-[1-8]$/.test(id) || SEEDED_COMPANY_NAMES.has(company);
    case 'lead':
      return /^lead-(10|[1-9])$/.test(id) || SEEDED_COMPANY_NAMES.has(company);
    case 'product':
      return /^prod-(10|[1-9])$/.test(id) && SEEDED_PRODUCT_SKUS.has(sku);
    case 'quote':
      return /^quote-[1-5]$/.test(id);
    case 'order':
      return /^ord-[1-8]$/.test(id);
    case 'invoice':
      return /^inv-[1-6]$/.test(id);
    case 'followup':
      return /^fu-[1-6]$/.test(id);
    case 'adjustment':
      return /^adj-[1-5]$/.test(id);
  }
}

export function isSeededRepName(name: string): boolean {
  return SEEDED_REPS.has(name.trim().toLowerCase());
}
