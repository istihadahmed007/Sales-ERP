import type { ErpDatabase } from '../types/erp';
import { createSeedDatabase } from './seedData';

export const STORAGE_KEY = 'northstar_sales_erp_db_v1';

/**
 * Repository boundary separating persistence from UI and domain logic.
 * Swap this implementation for REST / GraphQL / database adapters when a backend is added.
 */
export interface ErpRepository {
  load(): ErpDatabase;
  save(db: ErpDatabase): void;
  reset(): ErpDatabase;
}

class LocalStorageErpRepository implements ErpRepository {
  load(): ErpDatabase {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createSeedDatabase();
        this.save(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw) as Partial<ErpDatabase>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.leads) ||
        !Array.isArray(parsed.customers) ||
        !Array.isArray(parsed.products) ||
        !Array.isArray(parsed.quotes) ||
        !Array.isArray(parsed.orders) ||
        !Array.isArray(parsed.invoices) ||
        !parsed.settings
      ) {
        const seeded = createSeedDatabase();
        this.save(seeded);
        return seeded;
      }

      const fallback = createSeedDatabase();
      return {
        version: parsed.version ?? fallback.version,
        leads: parsed.leads,
        followUps: Array.isArray(parsed.followUps) ? parsed.followUps : [],
        customers: parsed.customers,
        products: parsed.products,
        stockAdjustments: Array.isArray(parsed.stockAdjustments)
          ? parsed.stockAdjustments
          : [],
        quotes: parsed.quotes,
        orders: parsed.orders,
        invoices: parsed.invoices,
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        settings: {
          ...fallback.settings,
          ...parsed.settings,
          automation: {
            ...fallback.settings.automation,
            ...(parsed.settings.automation ?? {}),
          },
        },
      };
    } catch {
      const seeded = createSeedDatabase();
      this.save(seeded);
      return seeded;
    }
  }

  save(db: ErpDatabase): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Ignore storage quota failures gracefully in restricted browser modes.
    }
  }

  reset(): ErpDatabase {
    const seeded = createSeedDatabase();
    this.save(seeded);
    return seeded;
  }
}

export const erpRepository: ErpRepository = new LocalStorageErpRepository();
