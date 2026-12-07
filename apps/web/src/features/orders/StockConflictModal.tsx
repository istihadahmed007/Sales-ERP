'use client';

import Link from 'next/link';
import { AlertTriangle, ExternalLink, PackageX } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import type { StockConflict } from './orderService';

export function StockConflictModal({
  open,
  onClose,
  conflicts,
  contextTitle = 'Insufficient Inventory to Confirm Order',
}: {
  open: boolean;
  onClose: () => void;
  conflicts: StockConflict[];
  contextTitle?: string;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={contextTitle}
      subtitle="No stock was deducted and the order was not created. Adjust stock or reduce item quantities below."
      size="lg"
      footer={
        <>
          <Link
            href="/inventory"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-sm font-medium text-navy-900 hover:bg-lavender-50"
          >
            Open Inventory
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
          >
            Adjust Quantities
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-900">
          <PackageX className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="font-semibold">
              Stock allocation rejected inside database transaction
            </p>
            <p className="mt-0.5 text-xs text-rose-800">
              {conflicts.length} product line
              {conflicts.length === 1 ? '' : 's'} exceed current warehouse
              on-hand stock. Restock inventory or lower quantities before
              retrying.
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#e6e5f5]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f7f7fc] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
              <tr>
                <th className="px-3.5 py-2.5">SKU</th>
                <th className="px-3.5 py-2.5">Product</th>
                <th className="px-3.5 py-2.5 text-right">Requested</th>
                <th className="px-3.5 py-2.5 text-right">On Hand</th>
                <th className="px-3.5 py-2.5 text-right">Shortage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ececf7]">
              {conflicts.map((conflict) => (
                <tr key={conflict.productId} className="bg-white">
                  <td className="px-3.5 py-2.5 font-mono text-xs text-[#64657e]">
                    {conflict.sku}
                  </td>
                  <td className="px-3.5 py-2.5 font-medium text-navy-900">
                    {conflict.productName}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-navy-900">
                    {conflict.requested} {conflict.unit}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-[#52536b]">
                    {conflict.available} {conflict.unit}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-rose-700">
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      -{conflict.shortage} {conflict.unit}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
