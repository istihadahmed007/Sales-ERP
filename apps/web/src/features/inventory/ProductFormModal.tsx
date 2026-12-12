'use client';

import { useState, type FormEvent } from 'react';
import type { Product } from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { useErp, type ProductInput } from '../store/useErp';

interface ProductFormModalProps {
  open: boolean;
  onClose: () => void;
  editingProduct?: Product | null;
}

export function ProductFormModal({
  open,
  onClose,
  editingProduct,
}: ProductFormModalProps) {
  if (!open) return null;
  return (
    <ProductFormContent
      key={editingProduct?.id ?? 'new-product'}
      onClose={onClose}
      editingProduct={editingProduct}
    />
  );
}

function ProductFormContent({
  onClose,
  editingProduct,
}: {
  onClose: () => void;
  editingProduct?: Product | null;
}) {
  const { db, currency, addProduct, updateProduct } = useErp();

  const [sku, setSku] = useState(editingProduct?.sku ?? '');
  const [name, setName] = useState(editingProduct?.name ?? '');
  const [category, setCategory] = useState(
    editingProduct?.category ?? 'General',
  );
  const [unit, setUnit] = useState(editingProduct?.unit ?? 'Unit');
  const [unitPrice, setUnitPrice] = useState(
    editingProduct ? String(editingProduct.unitPrice) : '0',
  );
  const [cost, setCost] = useState(
    editingProduct ? String(editingProduct.cost) : '0',
  );
  const [stockQuantity, setStockQuantity] = useState(
    editingProduct ? String(editingProduct.stockQuantity) : '0',
  );
  const [reorderLevel, setReorderLevel] = useState(
    editingProduct ? String(editingProduct.reorderLevel) : '10',
  );
  const [active, setActive] = useState(editingProduct?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    const trimmedSku = sku.trim().toUpperCase();
    if (!trimmedSku) {
      nextErrors.sku = 'SKU is required.';
    } else if (
      db.products.some(
        (p) =>
          p.id !== editingProduct?.id && p.sku.toUpperCase() === trimmedSku,
      )
    ) {
      nextErrors.sku = `SKU "${trimmedSku}" already exists.`;
    }
    if (!name.trim()) nextErrors.name = 'Product name is required.';
    if (!category.trim()) nextErrors.category = 'Category is required.';
    if (!unit.trim()) nextErrors.unit = 'Unit is required.';

    const parsedPrice = Number(unitPrice);
    const parsedCost = Number(cost);
    const parsedQty = Number(stockQuantity);
    const parsedReorder = Number(reorderLevel);

    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      nextErrors.unitPrice = 'Unit price cannot be negative.';
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      nextErrors.cost = 'Unit cost cannot be negative.';
    }
    if (!editingProduct && (!Number.isInteger(parsedQty) || parsedQty < 0)) {
      nextErrors.stockQuantity = 'Opening stock must be a whole number >= 0.';
    }
    if (!Number.isInteger(parsedReorder) || parsedReorder < 0) {
      nextErrors.reorderLevel = 'Reorder level must be a whole number >= 0.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: ProductInput = {
      sku: trimmedSku,
      name: name.trim(),
      category: category.trim(),
      unit: unit.trim(),
      unitPrice: parsedPrice,
      cost: parsedCost,
      stockQuantity: parsedQty,
      reorderLevel: parsedReorder,
      active,
    };

    setSaving(true);
    try {
      if (editingProduct) {
        const { stockQuantity: _ignored, ...rest } = payload;
        void _ignored;
        await updateProduct(editingProduct.id, rest);
      } else {
        await addProduct(payload);
      }
      onClose();
    } catch (err) {
      setErrors({
        submit: err instanceof Error ? err.message : 'Unable to save product.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editingProduct ? `Edit Product — ${editingProduct.sku}` : 'Add New Product'}
      subtitle="Manage catalog pricing, unit cost, and low-stock reorder thresholds."
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="product-form"
            disabled={saving}
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : editingProduct
                ? 'Save Product'
                : 'Add Product'}
          </button>
        </>
      }
    >
      <form
        id="product-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        {errors.submit && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errors.submit}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-sku"
            >
              SKU *
            </label>
            <input
              id="prod-sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g. SKU-101"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 font-mono text-sm uppercase"
            />
            {errors.sku && (
              <p className="mt-1 text-xs text-rose-600">{errors.sku}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-category"
            >
              Category *
            </label>
            <input
              id="prod-category"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
            {errors.category && (
              <p className="mt-1 text-xs text-rose-600">{errors.category}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-name"
            >
              Product Name *
            </label>
            <input
              id="prod-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Product title and specification"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-rose-600">{errors.name}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-unit"
            >
              Selling Unit *
            </label>
            <input
              id="prod-unit"
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="e.g. Case, Box, Unit"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
            {errors.unit && (
              <p className="mt-1 text-xs text-rose-600">{errors.unit}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-reorder"
            >
              Reorder Alert Level *
            </label>
            <input
              id="prod-reorder"
              type="number"
              min="0"
              step="1"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums"
            />
            {errors.reorderLevel && (
              <p className="mt-1 text-xs text-rose-600">
                {errors.reorderLevel}
              </p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-price"
            >
              Selling Price ({currency}) *
            </label>
            <input
              id="prod-price"
              type="number"
              min="0"
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums"
            />
            {errors.unitPrice && (
              <p className="mt-1 text-xs text-rose-600">{errors.unitPrice}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="prod-cost"
            >
              Unit Cost ({currency}) *
            </label>
            <input
              id="prod-cost"
              type="number"
              min="0"
              step="0.01"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums"
            />
            {errors.cost && (
              <p className="mt-1 text-xs text-rose-600">{errors.cost}</p>
            )}
          </div>

          {!editingProduct && (
            <div>
              <label
                className="mb-1 block text-xs font-medium text-slate-700"
                htmlFor="prod-stock"
              >
                Opening Stock Quantity *
              </label>
              <input
                id="prod-stock"
                type="number"
                min="0"
                step="1"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums"
              />
              {errors.stockQuantity && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.stockQuantity}
                </p>
              )}
            </div>
          )}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="rounded border-[#deddf0] text-lavender-700"
          />
          Active in catalog (available for quotes and sales orders)
        </label>
      </form>
    </Modal>
  );
}
