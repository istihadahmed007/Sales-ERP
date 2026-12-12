'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  Edit3,
  History,
  Plus,
  Search,
} from 'lucide-react';
import type { Product } from '@salesflow/shared-types';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { formatDateTime } from '@/utils/date';
import { formatCurrency, formatNumber, formatPercent } from '@/utils/format';
import { isProductLowStock } from '../automation/automationEngine';
import { useErp } from '../store/useErp';
import { ProductFormModal } from './ProductFormModal';
import { StockAdjustModal } from './StockAdjustModal';

export function InventoryPage() {
  const { db, currency, timezone } = useErp();
  const searchParams = useSearchParams();

  const initialProdSku = useMemo(() => {
    const prodId = searchParams.get('productId');
    if (!prodId) return '';
    return db.products.find((p) => p.id === prodId)?.sku ?? '';
  }, [db.products, searchParams]);

  const paramProductId = searchParams.get('productId');
  const paramFilter = searchParams.get('filter');

  const [tab, setTab] = useState<'catalog' | 'history'>('catalog');
  const [query, setQuery] = useState(initialProdSku);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [healthFilter, setHealthFilter] = useState<'ALL' | 'low' | 'out' | 'ok'>(
    paramFilter === 'low' ? 'low' : 'ALL',
  );

  useEffect(() => {
    if (paramProductId) {
      const sku = db.products.find((p) => p.id === paramProductId)?.sku;
      if (sku) {
        setQuery(sku);
        setTab('catalog');
      }
    }
  }, [paramProductId, db.products]);

  useEffect(() => {
    if (paramFilter === 'low') {
      setHealthFilter('low');
      setTab('catalog');
    }
  }, [paramFilter]);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(db.products.map((p) => p.category))).sort(),
    [db.products],
  );

  const lowStockCount = useMemo(
    () => db.products.filter(isProductLowStock).length,
    [db.products],
  );
  const outOfStockCount = useMemo(
    () => db.products.filter((p) => p.active && p.stockQuantity === 0).length,
    [db.products],
  );
  const totalInventoryCostValue = useMemo(
    () =>
      db.products
        .filter((p) => p.active)
        .reduce((s, p) => s + p.stockQuantity * p.cost, 0),
    [db.products],
  );
  const totalInventoryRetailValue = useMemo(
    () =>
      db.products
        .filter((p) => p.active)
        .reduce((s, p) => s + p.stockQuantity * p.unitPrice, 0),
    [db.products],
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (healthFilter === 'low' && !isProductLowStock(p)) return false;
      if (healthFilter === 'out' && (!p.active || p.stockQuantity > 0)) return false;
      if (
        healthFilter === 'ok' &&
        (p.stockQuantity <= p.reorderLevel || !p.active)
      ) {
        return false;
      }
      if (q) {
        return (
          p.sku.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [categoryFilter, db.products, healthFilter, query]);

  const filteredAdjustments = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.stockAdjustments.filter((adj) => {
      if (!q) return true;
      return (
        adj.sku.toLowerCase().includes(q) ||
        adj.productName.toLowerCase().includes(q) ||
        adj.reason.toLowerCase().includes(q) ||
        adj.type.toLowerCase().includes(q)
      );
    });
  }, [db.stockAdjustments, query]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Products & Inventory"
        description="SKU catalog, stock availability, reorder alerts, and atomic movement history."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setProductModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Catalog SKUs</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {formatNumber(db.products.filter((p) => p.active).length)} active
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Inventory Value (Cost / Retail)
          </p>
          <p className="mt-1 text-lg font-semibold text-navy-900 tabular-nums">
            {formatCurrency(totalInventoryCostValue, currency)}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            Retail: {formatCurrency(totalInventoryRetailValue, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Low Stock Alerts</p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {lowStockCount} SKUs
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Out of Stock</p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              outOfStockCount > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {outOfStockCount} SKUs
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e8e7f5] bg-white p-4">
        <div className="flex rounded-lg border border-[#e8e7f5] bg-[#fafafe] p-0.5">
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'catalog'
                ? 'bg-white text-navy-900 shadow-2xs'
                : 'text-slate-600'
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            Product Catalog ({db.products.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'history'
                ? 'bg-white text-navy-900 shadow-2xs'
                : 'text-slate-600'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Stock Movements ({db.stockAdjustments.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU or product..."
              className="w-56 rounded-lg border border-[#deddf0] py-1.5 pr-3 pl-9 text-sm"
            />
          </div>

          {tab === 'catalog' && (
            <>
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="ALL">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by stock status"
                value={healthFilter}
                onChange={(e) =>
                  setHealthFilter(
                    e.target.value as 'ALL' | 'low' | 'out' | 'ok',
                  )
                }
                className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="ALL">All Stock Status</option>
                <option value="low">Low / Out of Stock</option>
                <option value="out">Out of Stock Only</option>
                <option value="ok">Healthy Stock</option>
              </select>
            </>
          )}
        </div>
      </div>

      {tab === 'catalog' ? (
        filteredProducts.length === 0 ? (
          <EmptyState
            icon={<Boxes className="h-5 w-5" />}
            title={
              db.products.length === 0
                ? 'No products in catalog yet'
                : 'No products match your filters'
            }
            description={
              db.products.length === 0
                ? 'Add your first product SKU with unit price, cost, and opening stock to begin quoting and fulfilling orders.'
                : 'Adjust your SKU search or stock filter.'
            }
            action={
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setProductModalOpen(true);
                }}
                className="rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
              >
                + Add Product
              </button>
            }
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">SKU &amp; Product</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">Cost / Margin</th>
                    <th className="px-4 py-3 text-right">On Hand</th>
                    <th className="px-4 py-3">Health</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const margin =
                      p.unitPrice > 0
                        ? ((p.unitPrice - p.cost) / p.unitPrice) * 100
                        : 0;
                    const isOut = p.stockQuantity === 0;
                    const isLow = isProductLowStock(p);

                    return (
                      <tr key={p.id} className="hover:bg-[#fafafe]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-lavender-700">
                              {p.sku}
                            </span>
                            {!p.active && <Badge tone="slate">Inactive</Badge>}
                          </div>
                          <p className="font-medium text-navy-900">{p.name}</p>
                          <p className="text-xs text-slate-500">{p.unit}</p>
                        </td>

                        <td className="px-4 py-3 text-xs text-slate-600">
                          {p.category}
                        </td>

                        <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                          {formatCurrency(p.unitPrice, currency)}
                        </td>

                        <td className="px-4 py-3 text-right text-xs tabular-nums">
                          <p className="text-slate-700">
                            {formatCurrency(p.cost, currency)}
                          </p>
                          <p className="text-emerald-700">
                            {formatPercent(margin)}
                          </p>
                        </td>

                        <td className="px-4 py-3 text-right tabular-nums">
                          <p
                            className={`font-semibold ${
                              isOut
                                ? 'text-rose-600'
                                : isLow
                                  ? 'text-amber-700'
                                  : 'text-navy-900'
                            }`}
                          >
                            {formatNumber(p.stockQuantity)}
                          </p>
                          <p className="text-xs text-slate-400">
                            Reorder &le; {p.reorderLevel}
                          </p>
                        </td>

                        <td className="px-4 py-3">
                          {isOut ? (
                            <Badge tone="rose">
                              <AlertTriangle className="h-3 w-3" /> Out of Stock
                            </Badge>
                          ) : isLow ? (
                            <Badge tone="amber">
                              <AlertTriangle className="h-3 w-3" /> Low Stock
                            </Badge>
                          ) : (
                            <Badge tone="emerald">In Stock</Badge>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setAdjustTarget(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                            >
                              <ArrowUpDown className="h-3 w-3 text-lavender-700" />
                              Adjust
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p);
                                setProductModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredAdjustments.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No stock movement logs yet"
          description="Inventory restocks, manual adjustments, and sales order allocations appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">SKU &amp; Product</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Change</th>
                  <th className="px-4 py-3 text-right">Before &rarr; After</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAdjustments.map((adj) => (
                  <tr key={adj.id} className="hover:bg-[#fafafe]">
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">
                      {formatDateTime(adj.createdAt, timezone)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs font-semibold text-lavender-700">
                        {adj.sku}
                      </span>
                      <p className="text-xs font-medium text-navy-900">
                        {adj.productName}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          adj.quantityChange > 0
                            ? 'emerald'
                            : adj.type === 'Order Allocation'
                              ? 'lavender'
                              : 'rose'
                        }
                      >
                        {adj.type}
                      </Badge>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${
                        adj.quantityChange > 0
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                      }`}
                    >
                      {adj.quantityChange > 0
                        ? `+${adj.quantityChange}`
                        : adj.quantityChange}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-600 tabular-nums">
                      {adj.previousQuantity} &rarr;{' '}
                      <strong className="text-navy-900">
                        {adj.newQuantity}
                      </strong>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {adj.reason}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {adj.performedBy}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ProductFormModal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        editingProduct={editingProduct}
      />

      <StockAdjustModal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        product={adjustTarget}
      />
    </div>
  );
}
