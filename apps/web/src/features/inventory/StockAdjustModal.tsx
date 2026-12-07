'use client';

import { useState, type FormEvent } from 'react';
import type { Product, StockAdjustmentType } from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { useErp } from '../store/useErp';

interface StockAdjustModalProps {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  suggestedMinimumAdd?: number;
}

export function StockAdjustModal({
  open,
  onClose,
  product,
  suggestedMinimumAdd,
}: StockAdjustModalProps) {
  if (!open || !product) return null;
  return (
    <StockAdjustContent
      key={`${product.id}-${suggestedMinimumAdd ?? 0}`}
      onClose={onClose}
      product={product}
      suggestedMinimumAdd={suggestedMinimumAdd}
    />
  );
}

function StockAdjustContent({
  onClose,
  product,
  suggestedMinimumAdd,
}: {
  onClose: () => void;
  product: Product;
  suggestedMinimumAdd?: number;
}) {
  const { adjustProductStock } = useErp();

  const [mode, setMode] = useState<'add' | 'remove'>('add');
  const [qty, setQty] = useState(
    suggestedMinimumAdd && suggestedMinimumAdd > 0
      ? String(suggestedMinimumAdd)
      : '10',
  );
  const [type, setType] = useState<StockAdjustmentType>('Restock');
  const [referenceId, setReferenceId] = useState('');
  const [reason, setReason] = useState(
    suggestedMinimumAdd ? 'Replenishment for pending order' : 'Inbound stock receipt',
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const parsedQty = Math.floor(Number(qty));
  const signedDelta =
    Number.isFinite(parsedQty) && parsedQty > 0
      ? mode === 'add'
        ? parsedQty
        : -parsedQty
      : 0;
  const projected = product.stockQuantity + signedDelta;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setError('Quantity must be a whole number greater than 0.');
      return;
    }
    if (projected < 0) {
      setError('Adjustment cannot reduce stock below 0.');
      return;
    }
    if (!reason.trim()) {
      setError('Provide a short reason for the stock audit log.');
      return;
    }

    setSaving(true);
    try {
      const ok = await adjustProductStock({
        productId: product.id,
        type,
        quantityChange: signedDelta,
        reason: reason.trim(),
        referenceId: referenceId.trim() || null,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Adjust Stock — ${product.sku}`}
      subtitle={product.name}
      size="md"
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
            disabled={saving}
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-50"
          >
            {saving ? 'Applying...' : 'Apply Adjustment'}
          </button>
        </>
      }
    >
      <form
        id="stock-adjust-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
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
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="adj-qty"
            >
              Quantity *
            </label>
            <input
              id="adj-qty"
              type="number"
              min="1"
              step="1"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="adj-type"
            >
              Adjustment Type
            </label>
            <select
              id="adj-type"
              value={type}
              onChange={(e) => setType(e.target.value as StockAdjustmentType)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm"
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
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="adj-ref"
          >
            PO / Audit Reference (Optional)
          </label>
          <input
            id="adj-ref"
            type="text"
            value={referenceId}
            onChange={(e) => setReferenceId(e.target.value)}
            placeholder="e.g. PO-5012"
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="adj-reason"
          >
            Reason *
          </label>
          <input
            id="adj-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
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
