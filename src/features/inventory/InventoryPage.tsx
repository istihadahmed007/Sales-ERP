import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  Edit3,
  History,
  Plus,
  Search,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import type { Product } from '../../types/erp';
import { formatDateTime } from '../../utils/date';
import { formatCurrency, formatNumber, formatPercent } from '../../utils/format';
import { isProductLowStock } from '../automation/automationEngine';
import { useErp } from '../store/useErp';
import { ProductFormModal } from './ProductFormModal';
import { StockAdjustModal } from './StockAdjustModal';

export function InventoryPage() {
  const { db } = useErp();
  const [searchParams] = useSearchParams();

  const initialProdSku = useMemo(() => {
    const prodId = searchParams.get('productId');
    if (!prodId) return '';
    return db.products.find((p) => p.id === prodId)?.sku ?? '';
  }, [db.products, searchParams]);

  const [tab, setTab] = useState<'catalog' | 'history'>('catalog');
  const [query, setQuery] = useState(initialProdSku);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [healthFilter, setHealthFilter] = useState<'ALL' | 'low' | 'out' | 'ok'>(
    searchParams.get('filter') === 'low' ? 'low' : 'ALL',
  );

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
      db.products.reduce((s, p) => s + p.stockQuantity * p.cost, 0),
    [db.products],
  );
  const totalInventoryRetailValue = useMemo(
    () =>
      db.products.reduce((s, p) => s + p.stockQuantity * p.unitPrice, 0),
    [db.products],
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (healthFilter === 'low' && !isProductLowStock(p)) return false;
      if (healthFilter === 'out' && p.stockQuantity > 0) return false;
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
        description="Wholesale SKU catalog, stock availability, reorder alerts, and audit movement history."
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

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Catalog SKUs</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {formatNumber(db.products.filter((p) => p.active).length)} active
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Inventory Value (Cost / Wholesale)
          </p>
          <p className="mt-1 text-lg font-semibold text-navy-900 tabular-nums">
            {formatCurrency(totalInventoryCostValue)}{' '}
            <span className="text-xs font-normal text-slate-500">
              / {formatCurrency(totalInventoryRetailValue)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('catalog');
            setHealthFilter('low');
          }}
          className="rounded-2xl border border-[#e8e7f5] bg-white p-4 text-left transition hover:border-amber-300"
        >
          <p className="text-xs font-medium text-slate-500">
            Low-Stock Warnings
          </p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {lowStockCount} SKU{lowStockCount === 1 ? '' : 's'}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('catalog');
            setHealthFilter('out');
          }}
          className="rounded-2xl border border-[#e8e7f5] bg-white p-4 text-left transition hover:border-rose-300"
        >
          <p className="text-xs font-medium text-slate-500">Out of Stock</p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              outOfStockCount > 0 ? 'text-rose-600' : 'text-navy-900'
            }`}
          >
            {outOfStockCount} SKU{outOfStockCount === 1 ? '' : 's'}
          </p>
        </button>
      </div>

      {lowStockCount > 0 && (
        <div className="flex flex-col justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>Automation Alert:</strong> {lowStockCount} product
              {lowStockCount === 1 ? ' is' : 's are'} at or below reorder level.
              Orders exceeding available stock will be blocked until restocked.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setTab('catalog');
              setHealthFilter(healthFilter === 'low' ? 'ALL' : 'low');
            }}
            className="shrink-0 font-semibold underline"
          >
            {healthFilter === 'low' ? 'Show All SKUs' : 'Filter Low Stock'}
          </button>
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'catalog'
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Boxes className="h-3.5 w-3.5" />
              Product Catalog ({db.products.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'history'
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Stock Adjustment History ({db.stockAdjustments.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                tab === 'catalog'
                  ? 'Search SKU, name, category...'
                  : 'Filter history by SKU, product, reason...'
              }
              aria-label="Search inventory"
              className="w-full rounded-lg border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          {tab === 'catalog' && (
            <>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
              >
                <option value="ALL">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={healthFilter}
                onChange={(e) =>
                  setHealthFilter(
                    e.target.value as 'ALL' | 'low' | 'out' | 'ok',
                  )
                }
                aria-label="Filter by stock status"
                className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
              >
                <option value="ALL">All Stock Levels</option>
                <option value="low">Low &amp; Out of Stock</option>
                <option value="out">Out of Stock Only</option>
                <option value="ok">Healthy Stock</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* Content */}
      {tab === 'catalog' ? (
        filteredProducts.length === 0 ? (
          <EmptyState
            icon={<Boxes className="h-5 w-5" />}
            title="No matching products"
            description="Adjust your search or stock filter, or add a new SKU to the catalog."
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">SKU &amp; Product</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Unit Price</th>
                    <th className="px-4 py-3 text-right">Cost / Margin</th>
                    <th className="px-4 py-3 text-right">Available</th>
                    <th className="px-4 py-3 text-right">Reorder At</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((prod) => {
                    const isOut = prod.stockQuantity === 0;
                    const isLow =
                      prod.stockQuantity > 0 &&
                      prod.stockQuantity <= prod.reorderLevel;
                    const marginPct =
                      prod.unitPrice > 0
                        ? ((prod.unitPrice - prod.cost) / prod.unitPrice) * 100
                        : 0;

                    return (
                      <tr
                        key={prod.id}
                        className={`hover:bg-lavender-50/40 ${
                          isOut
                            ? 'bg-rose-50/35'
                            : isLow
                              ? 'bg-amber-50/30'
                              : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-navy-900">
                            {prod.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono font-medium text-slate-700">
                              {prod.sku}
                            </span>{' '}
                            • {prod.unit}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {prod.category}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-navy-900 tabular-nums">
                          {formatCurrency(prod.unitPrice)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-slate-600 tabular-nums">
                          <p>{formatCurrency(prod.cost)}</p>
                          <p className="text-slate-400">
                            {formatPercent(marginPct)} margin
                          </p>
                        </td>
                        <td
                          className={`px-4 py-3 text-right text-sm font-semibold tabular-nums ${
                            isOut
                              ? 'text-rose-600'
                              : isLow
                                ? 'text-amber-700'
                                : 'text-navy-900'
                          }`}
                        >
                          {formatNumber(prod.stockQuantity)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-slate-500 tabular-nums">
                          {formatNumber(prod.reorderLevel)}
                        </td>
                        <td className="px-4 py-3">
                          {!prod.active ? (
                            <Badge tone="slate">Inactive</Badge>
                          ) : isOut ? (
                            <Badge tone="rose">Out of Stock</Badge>
                          ) : isLow ? (
                            <Badge tone="amber">Low Stock</Badge>
                          ) : (
                            <Badge tone="emerald">In Stock</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setAdjustTarget(prod)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                            >
                              <ArrowUpDown className="h-3 w-3" />
                              Adjust Stock
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(prod);
                                setProductModalOpen(true);
                              }}
                              aria-label={`Edit ${prod.sku}`}
                              className="rounded-lg border border-[#e8e7f5] bg-white p-1.5 text-slate-500 hover:bg-[#fafafe] hover:text-slate-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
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
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          {filteredAdjustments.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No stock adjustments match your filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Change</th>
                    <th className="px-4 py-3 text-right">Stock Level</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAdjustments.map((adj) => (
                    <tr key={adj.id}>
                      <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(adj.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-slate-800">
                          {adj.sku}
                        </p>
                        <p className="text-xs text-slate-500">
                          {adj.productName}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            adj.quantityChange > 0
                              ? 'emerald'
                              : adj.type === 'Damage / Shrinkage'
                                ? 'rose'
                                : 'lavender'
                          }
                        >
                          {adj.type}
                        </Badge>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          adj.quantityChange >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-600'
                        }`}
                      >
                        {adj.quantityChange >= 0
                          ? `+${adj.quantityChange}`
                          : adj.quantityChange}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-600 tabular-nums">
                        {adj.previousQuantity} &rarr;{' '}
                        <strong className="text-navy-900">
                          {adj.newQuantity}
                        </strong>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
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
          )}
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
