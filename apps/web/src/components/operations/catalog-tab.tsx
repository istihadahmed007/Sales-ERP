'use client';

import { useState } from 'react';
import { Calculator, Layers, Plus, Tag, Tags } from 'lucide-react';
import { apiRequest } from '@/lib/crm-client';
import {
  PriceListRecord,
  ProductBrandRecord,
  ProductCategoryRecord,
  ProductRecord,
  ResolvedPriceResponse,
  TaxRateRecord,
} from '@/lib/operations-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  categories: ProductCategoryRecord[];
  brands: ProductBrandRecord[];
  taxRates: TaxRateRecord[];
  products: ProductRecord[];
  priceLists: PriceListRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function CatalogTab({
  accessToken,
  tenantId,
  companyId,
  categories,
  brands,
  taxRates,
  products,
  priceLists,
  onRefresh,
  onNotify,
}: Props) {
  const [submitting, setSubmitting] = useState(false);

  // Category / Brand / Tax forms
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [brandCode, setBrandCode] = useState('');
  const [brandName, setBrandName] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [taxName, setTaxName] = useState('');
  const [taxRatePercent, setTaxRatePercent] = useState('15');
  const [taxInclusive, setTaxInclusive] = useState(false);

  // Product form
  const [itemType, setItemType] = useState<'STOCKED_GOOD' | 'SERVICE' | 'CONSUMABLE'>('STOCKED_GOOD');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [prodName, setProdName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [taxRateId, setTaxRateId] = useState('');
  const [uom, setUom] = useState('EA');
  const [costPrice, setCostPrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [reorderQuantity, setReorderQuantity] = useState('10');
  const [trackLots, setTrackLots] = useState(false);
  const [trackSerials, setTrackSerials] = useState(false);

  // Variant form
  const [variantProductId, setVariantProductId] = useState('');
  const [variantSku, setVariantSku] = useState('');
  const [variantName, setVariantName] = useState('');
  const [variantCost, setVariantCost] = useState('0');
  const [variantPrice, setVariantPrice] = useState('0');

  // Price List & Tier simulator
  const [plCode, setPlCode] = useState('');
  const [plName, setPlName] = useState('');
  const [plPriority, setPlPriority] = useState('10');
  const [tierPlId, setTierPlId] = useState('');
  const [tierProdId, setTierProdId] = useState('');
  const [tierUnitPrice, setTierUnitPrice] = useState('0');
  const [tierMinQty, setTierMinQty] = useState('1');
  const [tierDiscount, setTierDiscount] = useState('0');

  const [simProdId, setSimProdId] = useState('');
  const [simPlId, setSimPlId] = useState('');
  const [simQty, setSimQty] = useState('1');
  const [simResult, setSimResult] = useState<ResolvedPriceResponse | null>(null);

  const ensureCompany = () => {
    if (!companyId) {
      onNotify('Create or select a company before creating catalog records', 'err');
      return false;
    }
    return true;
  };

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/catalog/categories`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          code: catCode,
          name: catName,
          ...(catParentId ? { parentId: catParentId } : {}),
        }),
      });
      setCatCode('');
      setCatName('');
      onNotify('Category created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create category', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateBrand(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/catalog/brands`, {
        method: 'POST',
        body: JSON.stringify({ companyId, code: brandCode, name: brandName }),
      });
      setBrandCode('');
      setBrandName('');
      onNotify('Brand created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create brand', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateTaxRate(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/catalog/tax-rates`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          code: taxCode,
          name: taxName,
          ratePercent: Number(taxRatePercent),
          isInclusive: taxInclusive,
        }),
      });
      setTaxCode('');
      setTaxName('');
      onNotify('Tax rate created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create tax rate', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/catalog/products`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          itemType,
          sku,
          name: prodName,
          unitOfMeasure: uom,
          costPrice: Number(costPrice),
          sellingPrice: Number(sellingPrice),
          reorderLevel: Number(reorderLevel),
          reorderQuantity: Number(reorderQuantity),
          trackInventory: itemType !== 'SERVICE',
          trackLots: itemType === 'SERVICE' ? false : trackLots,
          trackSerials: itemType === 'SERVICE' ? false : trackSerials,
          ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(brandId ? { brandId } : {}),
          ...(taxRateId ? { taxRateId } : {}),
        }),
      });
      setSku('');
      setBarcode('');
      setProdName('');
      onNotify('Product / service created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create product', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!variantProductId) return;
    setSubmitting(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/catalog/products/${variantProductId}/variants`,
        {
          method: 'POST',
          body: JSON.stringify({
            sku: variantSku,
            name: variantName,
            costPrice: Number(variantCost),
            sellingPrice: Number(variantPrice),
          }),
        },
      );
      setVariantSku('');
      setVariantName('');
      onNotify('Variant added');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create variant', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePriceList(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/catalog/price-lists`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          code: plCode,
          name: plName,
          priority: Number(plPriority),
        }),
      });
      setPlCode('');
      setPlName('');
      onNotify('Price list created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create price list', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpsertTier(e: React.FormEvent) {
    e.preventDefault();
    if (!tierPlId || !tierProdId) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/catalog/price-lists/${tierPlId}/items`, {
        method: 'PUT',
        body: JSON.stringify({
          items: [
            {
              productId: tierProdId,
              unitPrice: Number(tierUnitPrice),
              minQuantity: Number(tierMinQty),
              discountPercent: Number(tierDiscount),
            },
          ],
        }),
      });
      onNotify('Price list rule saved');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save price tier', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResolvePrice(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany() || !simProdId) return;
    try {
      const params = new URLSearchParams({
        companyId,
        productId: simProdId,
        quantity: simQty || '1',
      });
      if (simPlId) params.set('priceListId', simPlId);
      const result = await apiRequest<ResolvedPriceResponse>(
        accessToken,
        `/tenants/${tenantId}/catalog/resolve-price?${params.toString()}`,
      );
      setSimResult(result);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to resolve price', 'err');
    }
  }

  return (
    <div className="space-y-6">
      {/* Categories, Brands, Tax Configuration */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Layers className="h-4 w-4 text-teal-700" />
            <span>Categories ({categories.length})</span>
          </h3>
          <form onSubmit={handleCreateCategory} className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Code (ELEC)"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="text"
                placeholder="Category name"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
            </div>
            <div className="flex gap-2">
              <select
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">No parent category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Add
              </button>
            </div>
          </form>
          <ul className="mt-3 max-h-36 space-y-1 overflow-y-auto text-xs">
            {categories.map((c) => (
              <li key={c.id} className="flex justify-between rounded bg-slate-50 px-2 py-1">
                <span className="font-medium text-slate-800">{c.name}</span>
                <span className="font-mono text-slate-500">
                  {c.parent ? `${c.parent.code} / ` : ''}
                  {c.code}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Tags className="h-4 w-4 text-teal-700" />
            <span>Brands ({brands.length})</span>
          </h3>
          <form onSubmit={handleCreateBrand} className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Code (SUNMI)"
                value={brandCode}
                onChange={(e) => setBrandCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="text"
                placeholder="Brand name"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Add Brand
            </button>
          </form>
          <ul className="mt-3 max-h-36 space-y-1 overflow-y-auto text-xs">
            {brands.map((b) => (
              <li key={b.id} className="flex justify-between rounded bg-slate-50 px-2 py-1">
                <span className="font-medium text-slate-800">{b.name}</span>
                <span className="font-mono text-slate-500">{b.code}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Tag className="h-4 w-4 text-teal-700" />
            <span>Tax Configuration ({taxRates.length})</span>
          </h3>
          <form onSubmit={handleCreateTaxRate} className="mt-3 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="VAT15"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="text"
                placeholder="Tax name"
                value={taxName}
                onChange={(e) => setTaxName(e.target.value)}
                className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.01"
                placeholder="Rate %"
                value={taxRatePercent}
                onChange={(e) => setTaxRatePercent(e.target.value)}
                className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={taxInclusive}
                  onChange={(e) => setTaxInclusive(e.target.checked)}
                />
                <span>Inclusive</span>
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="ml-auto rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Add
              </button>
            </div>
          </form>
          <ul className="mt-3 max-h-36 space-y-1 overflow-y-auto text-xs">
            {taxRates.map((t) => (
              <li key={t.id} className="flex justify-between rounded bg-slate-50 px-2 py-1">
                <span className="font-medium text-slate-800">
                  {t.code} · {t.name}
                </span>
                <span className="font-mono text-slate-600">
                  {Number(t.ratePercent)}% {t.isInclusive ? 'Incl.' : 'Excl.'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Product & Service Catalog Creation + Variants */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Plus className="h-4 w-4 text-teal-700" />
            <span>Create Product or Service</span>
          </h3>
          <form onSubmit={handleCreateProduct} className="mt-3 grid gap-2.5 sm:grid-cols-4">
            <select
              value={itemType}
              onChange={(e) =>
                setItemType(e.target.value as 'STOCKED_GOOD' | 'SERVICE' | 'CONSUMABLE')
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="STOCKED_GOOD">Stocked Good</option>
              <option value="SERVICE">Service Item</option>
              <option value="CONSUMABLE">Consumable</option>
            </select>
            <input
              type="text"
              placeholder="SKU (POS-T2)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <input
              type="text"
              placeholder="Product / service name"
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
              required
            />
            <input
              type="text"
              placeholder="Barcode (optional)"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Category (optional)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={brandId}
              onChange={(e) => setBrandId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Brand (optional)</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={taxRateId}
              onChange={(e) => setTaxRateId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Tax rate (optional)</option>
              {taxRates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} ({Number(t.ratePercent)}%)
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="UoM (EA)"
              value={uom}
              onChange={(e) => setUom(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Cost Price"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Selling Price"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                placeholder="Reorder Lv"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                title="Reorder threshold"
              />
              <input
                type="number"
                placeholder="Order Qty"
                value={reorderQuantity}
                onChange={(e) => setReorderQuantity(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                title="Default reorder qty"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
              {itemType !== 'SERVICE' && (
                <>
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={trackLots}
                      onChange={(e) => setTrackLots(e.target.checked)}
                    />
                    <span>Track Lots / Expiry</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={trackSerials}
                      onChange={(e) => setTrackSerials(e.target.checked)}
                    />
                    <span>Track Serial Numbers</span>
                  </label>
                </>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Save Catalog Item
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Add Product Variant</h3>
          <form onSubmit={handleCreateVariant} className="mt-3 space-y-2.5">
            <select
              value={variantProductId}
              onChange={(e) => setVariantProductId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Select parent product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Variant SKU"
              value={variantSku}
              onChange={(e) => setVariantSku(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <input
              type="text"
              placeholder="Variant name (e.g. Black / 256GB)"
              value={variantName}
              onChange={(e) => setVariantName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                placeholder="Cost"
                value={variantCost}
                onChange={(e) => setVariantCost(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Selling Price"
                value={variantPrice}
                onChange={(e) => setVariantPrice(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Add Variant
            </button>
          </form>
        </div>
      </div>

      {/* Catalog Items Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900">
          Products &amp; Services ({products.length})
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-medium">SKU / Barcode</th>
                <th className="py-2 pr-3 font-medium">Item Name</th>
                <th className="py-2 pr-3 font-medium">Type &amp; Tracking</th>
                <th className="py-2 pr-3 font-medium">Cost</th>
                <th className="py-2 pr-3 font-medium">Sell Price</th>
                <th className="py-2 pr-3 font-medium">Tax / Reorder</th>
                <th className="py-2 font-medium">Variants</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 text-center text-slate-500">
                    No catalog products or services in this company yet.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3 font-mono">
                      <div className="font-semibold text-slate-900">{p.sku}</div>
                      {p.barcode && <div className="text-[11px] text-slate-500">{p.barcode}</div>}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {p.category?.name ?? 'Uncategorized'}
                        {p.brand ? ` · ${p.brand.name}` : ''}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {p.itemType}
                      </span>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {p.trackInventory ? 'Stocked' : 'Non-Stocked'}
                        {p.trackLots ? ' · Lots' : ''}
                        {p.trackSerials ? ' · Serials' : ''}
                      </div>
                    </td>
                    <td className="py-2 pr-3 font-mono">${Number(p.costPrice).toFixed(2)}</td>
                    <td className="py-2 pr-3 font-mono font-semibold text-slate-900">
                      ${Number(p.sellingPrice).toFixed(2)}
                    </td>
                    <td className="py-2 pr-3 text-[11px] text-slate-600">
                      {p.taxRate ? `${p.taxRate.code} (${Number(p.taxRate.ratePercent)}%)` : 'No tax'}
                      <div>Reorder ≤ {Number(p.reorderLevel)}</div>
                    </td>
                    <td className="py-2">
                      {p.variants && p.variants.length > 0 ? (
                        <div className="space-y-0.5">
                          {p.variants.map((v) => (
                            <div key={v.id} className="font-mono text-[11px] text-slate-700">
                              {v.sku} (${Number(v.sellingPrice).toFixed(2)})
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Price Lists & Live Effective Price Resolver */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Price Lists ({priceLists.length})</h3>
          <form onSubmit={handleCreatePriceList} className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Code (WHOLESALE)"
                value={plCode}
                onChange={(e) => setPlCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                placeholder="Priority"
                value={plPriority}
                onChange={(e) => setPlPriority(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <input
              type="text"
              placeholder="Price list name"
              value={plName}
              onChange={(e) => setPlName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Create Price List
            </button>
          </form>
          <ul className="mt-3 space-y-1 text-xs">
            {priceLists.map((pl) => (
              <li key={pl.id} className="rounded bg-slate-50 px-2.5 py-1.5">
                <div className="flex justify-between font-medium text-slate-800">
                  <span>{pl.name}</span>
                  <span className="font-mono text-slate-500">P{pl.priority}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {pl.items?.length ?? 0} tier rule(s)
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Set Price List Tier Rule</h3>
          <form onSubmit={handleUpsertTier} className="mt-3 space-y-2">
            <select
              value={tierPlId}
              onChange={(e) => setTierPlId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Select price list</option>
              {priceLists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.code} · {pl.name}
                </option>
              ))}
            </select>
            <select
              value={tierProdId}
              onChange={(e) => setTierProdId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Select product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="0.01"
                placeholder="Unit Price"
                value={tierUnitPrice}
                onChange={(e) => setTierUnitPrice(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                placeholder="Min Qty"
                value={tierMinQty}
                onChange={(e) => setTierMinQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.1"
                placeholder="Disc %"
                value={tierDiscount}
                onChange={(e) => setTierDiscount(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Save Tier Pricing
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Calculator className="h-4 w-4 text-teal-700" />
            <span>Live Effective Price Resolver</span>
          </h3>
          <form onSubmit={handleResolvePrice} className="mt-3 space-y-2">
            <select
              value={simProdId}
              onChange={(e) => setSimProdId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Select product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={simPlId}
                onChange={(e) => setSimPlId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="">Auto best price list</option>
                {priceLists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.code}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                placeholder="Qty"
                value={simQty}
                onChange={(e) => setSimQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              Calculate Effective Price &amp; Tax
            </button>
          </form>
          {simResult && (
            <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs text-teal-950">
              <div className="flex justify-between">
                <span>Applied List:</span>
                <span className="font-mono font-semibold">
                  {simResult.appliedPriceList?.code ?? 'BASE'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Effective Unit Price:</span>
                <span className="font-mono">${simResult.effectiveUnitPrice.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tax ({simResult.taxRatePercent}%):</span>
                <span className="font-mono">${simResult.taxAmountPerUnit.toFixed(2)}</span>
              </div>
              <div className="mt-1 flex justify-between border-t border-teal-200 pt-1 font-semibold">
                <span>Line Total ({simResult.quantity}x):</span>
                <span className="font-mono">${simResult.lineTotal.toFixed(2)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
