import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, ArrowRight, PackagePlus } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import type { Product } from '../../types/erp';
import { StockAdjustModal } from '../inventory/StockAdjustModal';
import type { StockConflict } from './orderService';
import { useErp } from '../store/useErp';

interface StockConflictModalProps {
  open: boolean;
  onClose: () => void;
  conflicts: StockConflict[];
  onRetryOrder: () => void;
  onEditSource?: () => void;
  editSourceLabel?: string;
}

export function StockConflictModal({
  open,
  onClose,
  conflicts,
  onRetryOrder,
  onEditSource,
  editSourceLabel = 'Adjust Quote Quantities',
}: StockConflictModalProps) {
  const { db } = useErp();
  const [restockTarget, setRestockTarget] = useState<{
    product: Product;
    shortage: number;
  } | null>(null);

  if (!open) return null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Insufficient Stock to Fulfill Order"
        subtitle="Orders cannot silently exceed available inventory. Resolve the shortage below before converting."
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
            {onEditSource && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditSource();
                }}
                className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                {editSourceLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onRetryOrder}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
            >
              Re-check Stock &amp; Create Order
              <ArrowRight className="h-4 w-4" />
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold">Order allocation blocked</p>
              <p className="mt-0.5 leading-relaxed">
                One or more line items request more units than are currently on
                hand. Receive stock into inventory or lower the requested
                quantity.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-200 rounded-xl border border-[#e8e7f5]">
            {conflicts.map((conflict) => {
              const liveProd = db.products.find(
                (p) => p.id === conflict.productId,
              );
              const liveAvailable = liveProd?.stockQuantity ?? conflict.available;
              const liveShortage = Math.max(0, conflict.requested - liveAvailable);
              return (
                <div
                  key={conflict.productId}
                  className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="text-sm font-semibold text-navy-900">
                      {conflict.productName}
                    </p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{conflict.sku}</span> •{' '}
                      {conflict.unit}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-3 text-xs tabular-nums">
                      <span>
                        Requested: <strong>{conflict.requested}</strong>
                      </span>
                      <span>
                        Available:{' '}
                        <strong
                          className={
                            liveShortage === 0
                              ? 'text-emerald-700'
                              : 'text-rose-600'
                          }
                        >
                          {liveAvailable}
                        </strong>
                      </span>
                      {liveShortage > 0 ? (
                        <span className="font-semibold text-rose-600">
                          Short by {liveShortage}
                        </span>
                      ) : (
                        <span className="font-semibold text-emerald-700">
                          Stock sufficient now
                        </span>
                      )}
                    </div>
                  </div>

                  {liveProd && liveShortage > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRestockTarget({
                          product: liveProd,
                          shortage: liveShortage,
                        })
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                    >
                      <PackagePlus className="h-3.5 w-3.5 text-lavender-700" />
                      Receive Stock (+{liveShortage})
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-500">
            Need to audit warehouse stock?{' '}
            <Link
              to="/inventory"
              onClick={onClose}
              className="font-medium text-lavender-700 hover:underline"
            >
              Open Products &amp; Inventory
            </Link>
          </p>
        </div>
      </Modal>

      <StockAdjustModal
        open={Boolean(restockTarget)}
        onClose={() => setRestockTarget(null)}
        product={restockTarget?.product ?? null}
        suggestedMinimumAdd={restockTarget?.shortage}
      />
    </>
  );
}
