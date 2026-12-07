import type { DocumentLineItem, Product } from '@salesflow/shared-types';

export interface StockConflict {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  requested: number;
  available: number;
  shortage: number;
}

export interface StockCheckResult {
  ok: boolean;
  conflicts: StockConflict[];
  projectedLowStock: Array<{
    product: Product;
    remaining: number;
  }>;
}

export function checkStockAvailability(
  lineItems: Pick<
    DocumentLineItem,
    'productId' | 'sku' | 'productName' | 'unit' | 'quantity'
  >[],
  products: Product[],
): StockCheckResult {
  const qtyByProduct = new Map<
    string,
    {
      requested: number;
      fallbackSku: string;
      fallbackName: string;
      fallbackUnit: string;
    }
  >();

  for (const item of lineItems) {
    const existing = qtyByProduct.get(item.productId);
    if (existing) {
      existing.requested += item.quantity;
    } else {
      qtyByProduct.set(item.productId, {
        requested: item.quantity,
        fallbackSku: item.sku,
        fallbackName: item.productName,
        fallbackUnit: item.unit,
      });
    }
  }

  const conflicts: StockConflict[] = [];
  const projectedLowStock: Array<{ product: Product; remaining: number }> = [];

  for (const [productId, entry] of qtyByProduct.entries()) {
    const product = products.find((p) => p.id === productId);
    if (!product) {
      conflicts.push({
        productId,
        sku: entry.fallbackSku,
        productName: entry.fallbackName,
        unit: entry.fallbackUnit,
        requested: entry.requested,
        available: 0,
        shortage: entry.requested,
      });
      continue;
    }

    if (entry.requested > product.stockQuantity) {
      conflicts.push({
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        unit: product.unit,
        requested: entry.requested,
        available: product.stockQuantity,
        shortage: entry.requested - product.stockQuantity,
      });
    } else {
      const remaining = product.stockQuantity - entry.requested;
      if (remaining <= product.reorderLevel) {
        projectedLowStock.push({ product, remaining });
      }
    }
  }

  return {
    ok: conflicts.length === 0,
    conflicts,
    projectedLowStock,
  };
}
