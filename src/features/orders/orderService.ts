import type {
  DocumentLineItem,
  Product,
  SalesOrder,
  StockAdjustment,
} from '../../types/erp';
import { createId } from '../../utils/id';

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
  lineItems: Pick<DocumentLineItem, 'productId' | 'sku' | 'productName' | 'unit' | 'quantity'>[],
  products: Product[],
): StockCheckResult {
  const qtyByProduct = new Map<
    string,
    { requested: number; fallbackSku: string; fallbackName: string; fallbackUnit: string }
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

export function applyOrderInventoryAllocation(
  order: Pick<SalesOrder, 'id' | 'orderNumber' | 'lineItems'>,
  products: Product[],
  actor: string,
  timestamp: string = new Date().toISOString(),
): { updatedProducts: Product[]; adjustments: StockAdjustment[] } {
  const qtyByProduct = new Map<string, number>();
  for (const item of order.lineItems) {
    qtyByProduct.set(
      item.productId,
      (qtyByProduct.get(item.productId) ?? 0) + item.quantity,
    );
  }

  const adjustments: StockAdjustment[] = [];
  const updatedProducts = products.map((product) => {
    const deducted = qtyByProduct.get(product.id);
    if (!deducted) return product;
    const previousQuantity = product.stockQuantity;
    const newQuantity = Math.max(0, previousQuantity - deducted);
    adjustments.push({
      id: createId('adj'),
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      type: 'Order Allocation',
      quantityChange: -deducted,
      previousQuantity,
      newQuantity,
      reason: `Allocated to sales order ${order.orderNumber}`,
      referenceId: order.id,
      performedBy: actor,
      createdAt: timestamp,
    });
    return {
      ...product,
      stockQuantity: newQuantity,
      updatedAt: timestamp,
    };
  });

  return { updatedProducts, adjustments };
}

export function applyOrderCancellationRestock(
  order: Pick<SalesOrder, 'id' | 'orderNumber' | 'lineItems'>,
  products: Product[],
  actor: string,
  timestamp: string = new Date().toISOString(),
): { updatedProducts: Product[]; adjustments: StockAdjustment[] } {
  const qtyByProduct = new Map<string, number>();
  for (const item of order.lineItems) {
    qtyByProduct.set(
      item.productId,
      (qtyByProduct.get(item.productId) ?? 0) + item.quantity,
    );
  }

  const adjustments: StockAdjustment[] = [];
  const updatedProducts = products.map((product) => {
    const restored = qtyByProduct.get(product.id);
    if (!restored) return product;
    const previousQuantity = product.stockQuantity;
    const newQuantity = previousQuantity + restored;
    adjustments.push({
      id: createId('adj'),
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      type: 'Order Cancellation',
      quantityChange: restored,
      previousQuantity,
      newQuantity,
      reason: `Restocked from cancelled order ${order.orderNumber}`,
      referenceId: order.id,
      performedBy: actor,
      createdAt: timestamp,
    });
    return {
      ...product,
      stockQuantity: newQuantity,
      updatedAt: timestamp,
    };
  });

  return { updatedProducts, adjustments };
}
