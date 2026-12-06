import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/ui/Modal';
import type { Product, StockAdjustmentType } from '../../types/erp';
import { useErp } from '../store/useErp';

interface StockAdjustModalProps {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  suggestedMinimumAdd?: number;
  onAdjusted?: () => void;
}

export function StockAdjustModal({
  open,
  onClose,
  product,
  suggestedMinimumAdd,
  onAdjusted,
}: StockAdjustModalProps) {
  if (!open || !product) return null;
  return (
    <StockAdjustContent
      key={`${product.id}-${suggestedMinimumAdd ?? 'default'}`}
      onClose={onClose}
      product={product}
      suggestedMinimumAdd={suggestedMinimumAdd}
      onAdjusted={onAdjusted}
    />
  );
}

function StockAdjustContent({
  onClose,
  product,
  suggestedMinimumAdd,
  onAdjusted,
}: {
  onClose: () => void;
  product: Product;
  suggestedMinimumAdd?: number;
  onAdjusted?: () => void;
}) {
  const { adjustStock } = useErp();

  const [mode, setMode] = useState<'add' | 'remove'>('add');
  const [qty, setQty] = useState(
    suggestedMinimumAdd && suggestedMinimumAdd > 0
      ? String(suggestedMinimumAdd)
      : '20',
  );
  const [type, setType] = useState<StockAdjustmentType>('Restock');
  const [reason, setReason] = useState(
    suggestedMinimumAdd && suggestedMinimumAdd > 0
      ? 'Replenishment shipment received for pending order'
      : 'Inbound supplier shipment received',
  );
  const [referenceId, setReferenceId] = useState('');
  const [error, setError] = useState('');

  const parsedQty = Number.parseInt(qty, 10);
  const delta =
    Number.isFinite(parsedQty) && parsedQty > 0
      ? mode === 'add'
        ? parsedQty
        : -parsedQty
      : 0;
  const projected = product.stockQuantity + delta;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setError('Enter a whole quantity greater than 0.');
      return;
    }
    if (!reason.trim()) {
      setError('Provide a short reason for the stock audit log.');
      return;
    }
    const res = adjustStock({
      productId: product.id,
      quantityChange: delta,
      type,
      reason,
      referenceId: referenceId.trim() || null,
    });
    if (!res.ok) {
      setError(res.error ?? 'Failed to adjust stock.');
      return;
    }
    onAdjusted?.();
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Adjust Inventory — ${product.sku}`}
      subtitle={`${product.name} (${product.unit})`}
      size="sm"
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
            form="stock-adjust-form"
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
          >
            Apply Adjustment
          </button>
        </>
      }
    >
      <form id="stock-adjust-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-[#e8e7f5] bg-[#fafafe] px-3.5 py-2.5 text-sm">
          <span className="text-slate-600">Current On-Hand:</span>
          <strong className="font-semibold text-navy-900 tabular-nums">
            {product.stockQuantity} {product.unit}
          </strong>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('add');
              setType('Restock');
            }}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              mode === 'add'
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                : 'border-[#e8e7f5] bg-white text-slate-600'
            }`}
          >
            + Add Stock (Restock)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('remove');
              setType('Damage / Shrinkage');
            }}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              mode === 'remove'
                ? 'border-rose-600 bg-rose-50 text-rose-800'
                : 'border-[#e8e7f5] bg-white text-slate-600'
            }`}
          >
            − Deduct Stock
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="adj-qty">
              Quantity *
            </label>
            <input
              id="adj-qty"
              type="number"
              min="1"
              step="1"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="adj-type">
              Adjustment Type
            </label>
            <select
              id="adj-type"
              value={type}
              onChange={(e) => setType(e.target.value as StockAdjustmentType)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {mode === 'add' ? (
                <>
                  <option value="Restock">Restock</option>
                  <option value="Manual Adjustment">Manual Adjustment</option>
                </>
              ) : (
                <>
                  <option value="Damage / Shrinkage">Damage / Shrinkage</option>
                  <option value="Manual Adjustment">Manual Adjustment</option>
                </>
              )}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="adj-ref">
            PO / Audit Reference (Optional)
          </label>
          <input
            id="adj-ref"
            type="text"
            value={referenceId}
            onChange={(e) => setReferenceId(e.target.value)}
            placeholder="e.g. PO-5012"
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="adj-reason">
            Reason *
          </label>
          <input
            id="adj-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason recorded in stock movement log"
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-[#e8e7f5] px-3.5 py-2 text-xs">
          <span className="text-slate-600">Projected Stock After Adjustment:</span>
          <strong
            className={`font-semibold tabular-nums ${
              projected < 0
                ? 'text-rose-600'
                : projected <= product.reorderLevel
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {projected} {product.unit}
          </strong>
        </div>

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      </form>
    </Modal>
  );
}
