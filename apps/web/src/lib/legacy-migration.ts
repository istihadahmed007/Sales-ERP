export const LEGACY_STORAGE_KEY = 'northstar_sales_erp_db_v1';
export const LEGACY_BACKUP_KEY = 'salesflow_legacy_localstorage_backup_v1';
export const LEGACY_MIGRATION_STATUS_KEY = 'salesflow_legacy_migration_done_v1';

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

export interface FilteredLegacyPayload {
  hasLegacyData: boolean;
  customers: Array<Record<string, unknown>>;
  leads: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  discardedSeededCount: number;
}

export function isSeededLegacyRecord(
  kind: 'customer' | 'lead' | 'product',
  rec: Record<string, unknown>,
): boolean {
  const id = typeof rec.id === 'string' ? rec.id : '';
  const email = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
  const sku = typeof rec.sku === 'string' ? rec.sku.trim().toUpperCase() : '';
  const company =
    typeof rec.companyName === 'string'
      ? rec.companyName.trim().toLowerCase()
      : typeof rec.company === 'string'
        ? rec.company.trim().toLowerCase()
        : '';

  if (email.endsWith('@northstarwholesale.example')) return true;

  if (kind === 'customer') {
    return /^cust-[1-8]$/.test(id) || SEEDED_COMPANY_NAMES.has(company);
  }
  if (kind === 'lead') {
    return /^lead-(10|[1-9])$/.test(id) || SEEDED_COMPANY_NAMES.has(company);
  }
  return /^prod-(10|[1-9])$/.test(id) && SEEDED_PRODUCT_SKUS.has(sku);
}

/**
 * Safely backs up existing LocalStorage data once, removes identifiable Northstar seeded fixtures,
 * and returns any genuine user-created records waiting for optional database import.
 */
export function inspectAndBackupLegacyLocalStorage(
  storage: Storage = window.localStorage,
): FilteredLegacyPayload | null {
  try {
    if (storage.getItem(LEGACY_MIGRATION_STATUS_KEY)) {
      return null;
    }

    const raw = storage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    // Back up original data untouched before filtering
    if (!storage.getItem(LEGACY_BACKUP_KEY)) {
      storage.setItem(LEGACY_BACKUP_KEY, raw);
    }

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const rawCustomers = Array.isArray(parsed.customers)
      ? (parsed.customers as Array<Record<string, unknown>>)
      : [];
    const rawLeads = Array.isArray(parsed.leads)
      ? (parsed.leads as Array<Record<string, unknown>>)
      : [];
    const rawProducts = Array.isArray(parsed.products)
      ? (parsed.products as Array<Record<string, unknown>>)
      : [];

    const customers = rawCustomers.filter(
      (c) => !isSeededLegacyRecord('customer', c),
    );
    const leads = rawLeads.filter((l) => !isSeededLegacyRecord('lead', l));
    const products = rawProducts.filter(
      (p) => !isSeededLegacyRecord('product', p),
    );

    const discardedSeededCount =
      rawCustomers.length -
      customers.length +
      (rawLeads.length - leads.length) +
      (rawProducts.length - products.length);

    const genuineCount = customers.length + leads.length + products.length;
    if (genuineCount === 0) {
      // Only seeded demo records existed; remove legacy key cleanly after backup
      storage.removeItem(LEGACY_STORAGE_KEY);
      storage.setItem(LEGACY_MIGRATION_STATUS_KEY, 'cleaned_seeded_only');
      return null;
    }

    return {
      hasLegacyData: true,
      customers,
      leads,
      products,
      discardedSeededCount,
    };
  } catch {
    return null;
  }
}

export function markLegacyMigrationComplete(
  outcome: 'imported' | 'dismissed',
  storage: Storage = window.localStorage,
): void {
  try {
    storage.removeItem(LEGACY_STORAGE_KEY);
    storage.setItem(LEGACY_MIGRATION_STATUS_KEY, outcome);
  } catch {
    // Ignore storage restriction errors
  }
}
