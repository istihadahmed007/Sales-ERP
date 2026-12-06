import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/ui/Modal';
import type { Product } from '../../types/erp';
import { useErp, type ProductInput } from '../store/useErp';

interface ProductFormModalProps {
  open: boolean;
  onClose: () => void;
  editingProduct?: Product | null;
}

const DEFAULT_CATEGORIES = [
  'Packaging & Shipping',
  'Foodservice Supplies',
  'Janitorial & Safety',
  'Warehouse Equipment',
  'Beverage & Dry Goods',
];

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
  const { db, addProduct, updateProduct } = useErp();

  const [sku, setSku] = useState(editingProduct?.sku ?? '');
  const [name, setName] = useState(editingProduct?.name ?? '');
  const [category, setCategory] = useState(
    editingProduct?.category ?? DEFAULT_CATEGORIES[0],
  );
  const [unit, setUnit] = useState(editingProduct?.unit ?? 'Case (24ct)');
  const [unitPrice, setUnitPrice] = useState(
    editingProduct ? String(editingProduct.unitPrice) : '50.00',
  );
  const [cost, setCost] = useState(
    editingProduct ? String(editingProduct.cost) : '30.00',
  );
  const [stockQuantity, setStockQuantity] = useState(
    editingProduct ? String(editingProduct.stockQuantity) : '25',
  );
  const [reorderLevel, setReorderLevel] = useState(
    editingProduct ? String(editingProduct.reorderLevel) : '10',
  );
  const [active, setActive] = useState(editingProduct?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    const cleanSku = sku.trim().toUpperCase();
    if (!cleanSku) {
      nextErrors.sku = 'SKU is required.';
    } else if (
      db.products.some(
        (p) => p.id !== editingProduct?.id && p.sku.toUpperCase() === cleanSku,
      )
    ) {
      nextErrors.sku = `SKU "${cleanSku}" already exists.`;
    }
    if (!name.trim()) nextErrors.name = 'Product name is required.';
    if (!category.trim()) nextErrors.category = 'Category is required.';
    if (!unit.trim()) nextErrors.unit = 'Unit of measure is required.';

    const parsedPrice = Number(unitPrice);
    const parsedCost = Number(cost);
    const parsedStock = Number(stockQuantity);
    const parsedReorder = Number(reorderLevel);

    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      nextErrors.unitPrice = 'Unit price must be $0 or greater.';
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      nextErrors.cost = 'Cost must be $0 or greater.';
    }
    if (
      !Number.isFinite(parsedStock) ||
      parsedStock < 0 ||
      !Number.isInteger(parsedStock)
    ) {
      nextErrors.stockQuantity = 'Stock must be a whole number >= 0.';
    }
    if (
      !Number.isFinite(parsedReorder) ||
      parsedReorder < 0 ||
      !Number.isInteger(parsedReorder)
    ) {
      nextErrors.reorderLevel = 'Reorder level must be a whole number >= 0.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: ProductInput = {
      sku: cleanSku,
      name,
      category,
      unit,
      unitPrice: parsedPrice,
      cost: parsedCost,
      stockQuantity: parsedStock,
      reorderLevel: parsedReorder,
      active,
    };

    if (editingProduct) {
      updateProduct(editingProduct.id, payload);
    } else {
      addProduct(payload);
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={
        editingProduct
          ? `Edit Product — ${editingProduct.sku}`
          : 'Add Catalog Product'
      }
      subtitle="Wholesale pricing, cost, and reorder threshold configuration."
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
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
          >
            {editingProduct ? 'Save Product' : 'Create Product'}
          </button>
        </>
      }
    >
      <form id="product-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-sku">
              SKU *
            </label>
            <input
              id="prod-sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g. PKG-120"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 font-mono text-sm uppercase focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.sku && (
              <p className="mt-1 text-xs text-rose-600">{errors.sku}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-name">
              Product Name *
            </label>
            <input
              id="prod-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Heavy-Duty Kraft Mailers 12x15"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-rose-600">{errors.name}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-cat">
              Category *
            </label>
            <input
              id="prod-cat"
              list="category-options"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            <datalist id="category-options">
              {DEFAULT_CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {errors.category && (
              <p className="mt-1 text-xs text-rose-600">{errors.category}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-unit">
              Selling Unit *
            </label>
            <input
              id="prod-unit"
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="e.g. Case (24ct), Pallet, Unit"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.unit && (
              <p className="mt-1 text-xs text-rose-600">{errors.unit}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-price">
              Wholesale Unit Price ($) *
            </label>
            <input
              id="prod-price"
              type="number"
              min="0"
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.unitPrice && (
              <p className="mt-1 text-xs text-rose-600">{errors.unitPrice}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-cost">
              Unit Cost ($) *
            </label>
            <input
              id="prod-cost"
              type="number"
              min="0"
              step="0.01"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.cost && (
              <p className="mt-1 text-xs text-rose-600">{errors.cost}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-stock">
              Stock On Hand *
            </label>
            <input
              id="prod-stock"
              type="number"
              min="0"
              step="1"
              value={stockQuantity}
              onChange={(e) => setStockQuantity(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.stockQuantity && (
              <p className="mt-1 text-xs text-rose-600">
                {errors.stockQuantity}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="prod-reorder">
              Reorder Level *
            </label>
            <input
              id="prod-reorder"
              type="number"
              min="0"
              step="1"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.reorderLevel && (
              <p className="mt-1 text-xs text-rose-600">{errors.reorderLevel}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 rounded border-[#deddf0] text-lavender-700"
              />
              Active in catalog (monitored by low-stock alerts and available for quotes)
            </label>
          </div>
        </div>
      </form>
    </Modal>
  );
}
