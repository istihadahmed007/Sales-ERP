import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import type { DocumentLineItem } from '../../types/erp';
import { todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { createId } from '../../utils/id';
import {
  calculateLineTotal,
  calculateQuoteTotals,
  getLineItemsStockWarnings,
} from '../quotes/quoteMath';
import type { StockConflict } from './orderService';
import { StockConflictModal } from './StockConflictModal';
import { useErp, type DirectOrderInput } from '../store/useErp';

interface DirectOrderModalProps {
  open: boolean;
  onClose: () => void;
  onOrderCreated?: (orderId: string) => void;
}

export function DirectOrderModal({
  open,
  onClose,
  onOrderCreated,
}: DirectOrderModalProps) {
  if (!open) return null;
  return (
    <DirectOrderContent
      key="direct-order-modal"
      onClose={onClose}
      onOrderCreated={onOrderCreated}
    />
  );
}

function DirectOrderContent({
  onClose,
  onOrderCreated,
}: {
  onClose: () => void;
  onOrderCreated?: (orderId: string) => void;
}) {
  const { db, createDirectOrder } = useErp();

  const activeProducts = useMemo(
    () => db.products.filter((p) => p.active),
    [db.products],
  );

  const firstCust = db.customers[0];
  const firstProd =
    activeProducts.find((p) => p.stockQuantity > 0) ?? activeProducts[0];

  const [customerId, setCustomerId] = useState(firstCust?.id ?? '');
  const [owner, setOwner] = useState(
    firstCust?.assignedRep ??
      (db.settings.currentUser !== 'Sales Manager'
        ? db.settings.currentUser
        : (db.settings.reps[0] ?? 'Maya Lin')),
  );
  const [orderDate, setOrderDate] = useState(todayISO());
  const [discountPercent, setDiscountPercent] = useState('0');
  const [taxRate, setTaxRate] = useState(
    firstCust?.taxExempt ? '0' : String(db.settings.defaultTaxRate),
  );
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<DocumentLineItem[]>(() =>
    firstProd
      ? [
          {
            id: createId('ol'),
            productId: firstProd.id,
            sku: firstProd.sku,
            productName: firstProd.name,
            unit: firstProd.unit,
            quantity: 1,
            unitPrice: firstProd.unitPrice,
            lineTotal: calculateLineTotal(1, firstProd.unitPrice),
          },
        ]
      : [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<StockConflict[]>([]);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);

  const parsedDiscount = Number(discountPercent) || 0;
  const parsedTaxRate = Number(taxRate) || 0;
  const totals = useMemo(
    () => calculateQuoteTotals(lineItems, parsedDiscount, parsedTaxRate),
    [lineItems, parsedDiscount, parsedTaxRate],
  );
  const stockWarnings = useMemo(
    () => getLineItemsStockWarnings(lineItems, db.products),
    [db.products, lineItems],
  );

  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    const cust = db.customers.find((c) => c.id === nextCustomerId);
    if (cust) {
      setOwner(cust.assignedRep);
      setTaxRate(cust.taxExempt ? '0' : String(db.settings.defaultTaxRate));
    }
  };

  const handleProductChange = (idx: number, productId: string) => {
    const prod = db.products.find((p) => p.id === productId);
    if (!prod) return;
    setLineItems((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              productId: prod.id,
              sku: prod.sku,
              productName: prod.name,
              unit: prod.unit,
              unitPrice: prod.unitPrice,
              lineTotal: calculateLineTotal(item.quantity, prod.unitPrice),
            }
          : item,
      ),
    );
  };

  const handleQtyChange = (idx: number, raw: string) => {
    const qty = Number(raw);
    setLineItems((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              quantity: Number.isFinite(qty) ? qty : 0,
              lineTotal: calculateLineTotal(qty, item.unitPrice),
            }
          : item,
      ),
    );
  };

  const handlePriceChange = (idx: number, raw: string) => {
    const price = Number(raw);
    setLineItems((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              unitPrice: Number.isFinite(price) ? price : 0,
              lineTotal: calculateLineTotal(item.quantity, price),
            }
          : item,
      ),
    );
  };

  const attemptCreateOrder = () => {
    const cleanLines = lineItems.map((li) => ({
      ...li,
      lineTotal: calculateLineTotal(li.quantity, li.unitPrice),
    }));
    const payload: DirectOrderInput = {
      customerId,
      owner,
      orderDate,
      lineItems: cleanLines,
      discountPercent: parsedDiscount,
      taxRate: parsedTaxRate,
      notes,
    };
    const res = createDirectOrder(payload);
    if (res.ok) {
      setConflictModalOpen(false);
      onOrderCreated?.(res.order.id);
      onClose();
    } else if (res.conflicts.length > 0) {
      setConflicts(res.conflicts);
      setConflictModalOpen(true);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!customerId) nextErrors.customerId = 'Select a customer.';
    if (!orderDate) nextErrors.orderDate = 'Order date is required.';
    if (lineItems.length === 0) {
      nextErrors.lineItems = 'Add at least one item.';
    } else {
      lineItems.forEach((li, idx) => {
        if (!Number.isInteger(li.quantity) || li.quantity <= 0) {
          nextErrors[`qty_${idx}`] = 'Whole qty > 0 required.';
        }
        if (!Number.isFinite(li.unitPrice) || li.unitPrice < 0) {
          nextErrors[`price_${idx}`] = 'Price >= 0 required.';
        }
      });
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    attemptCreateOrder();
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="New Direct Sales Order"
        subtitle="Validates live inventory stock before confirming and allocating quantities."
        size="xl"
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
              form="direct-order-form"
              className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
            >
              Confirm Order &amp; Allocate Stock
            </button>
          </>
        }
      >
        <form
          id="direct-order-form"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="ord-cust">
                Customer *
              </label>
              <select
                id="ord-cust"
                value={customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                <option value="">Select customer...</option>
                {db.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName || c.name}
                  </option>
                ))}
              </select>
              {errors.customerId && (
                <p className="mt-1 text-xs text-rose-600">{errors.customerId}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="ord-date">
                Order Date *
              </label>
              <input
                id="ord-date"
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="ord-rep">
                Sales Rep
              </label>
              <select
                id="ord-rep"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                {db.settings.reps.map((rep) => (
                  <option key={rep} value={rep}>
                    {rep}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Order Items
              </h3>
              <button
                type="button"
                onClick={() => {
                  const p = activeProducts[0];
                  if (!p) return;
                  setLineItems((prev) => [
                    ...prev,
                    {
                      id: createId('ol'),
                      productId: p.id,
                      sku: p.sku,
                      productName: p.name,
                      unit: p.unit,
                      quantity: 1,
                      unitPrice: p.unitPrice,
                      lineTotal: calculateLineTotal(1, p.unitPrice),
                    },
                  ]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#deddf0] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                <Plus className="h-3.5 w-3.5" /> Add Item
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#e8e7f5]">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Product (Available)</th>
                    <th className="w-24 px-3 py-2 text-right">Qty</th>
                    <th className="w-32 px-3 py-2 text-right">Unit Price ($)</th>
                    <th className="w-28 px-3 py-2 text-right">Total</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {lineItems.map((li, idx) => {
                    const prod = db.products.find((p) => p.id === li.productId);
                    const exceeds = prod && li.quantity > prod.stockQuantity;
                    return (
                      <tr key={li.id}>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Order line ${idx + 1} product`}
                            value={li.productId}
                            onChange={(e) =>
                              handleProductChange(idx, e.target.value)
                            }
                            className="w-full min-w-52 rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
                          >
                            {db.products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.sku} — {p.name} ({p.stockQuantity} in stock)
                              </option>
                            ))}
                          </select>
                          {exceeds && (
                            <p className="mt-1 text-[11px] font-semibold text-rose-600">
                              Exceeds available stock ({prod.stockQuantity} on
                              hand)
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={li.quantity}
                            onChange={(e) =>
                              handleQtyChange(idx, e.target.value)
                            }
                            className="w-full rounded-lg border border-[#deddf0] px-2 py-1.5 text-right text-xs tabular-nums focus:border-lavender-500 focus:outline-hidden"
                          />
                          {errors[`qty_${idx}`] && (
                            <p className="text-[10px] text-rose-600">
                              {errors[`qty_${idx}`]}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={li.unitPrice}
                            onChange={(e) =>
                              handlePriceChange(idx, e.target.value)
                            }
                            className="w-full rounded-lg border border-[#deddf0] px-2 py-1.5 text-right text-xs tabular-nums focus:border-lavender-500 focus:outline-hidden"
                          />
                          {errors[`price_${idx}`] && (
                            <p className="text-[10px] text-rose-600">
                              {errors[`price_${idx}`]}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums">
                          {formatCurrency(
                            calculateLineTotal(li.quantity, li.unitPrice),
                          )}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={lineItems.length <= 1}
                            onClick={() =>
                              setLineItems((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-35"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {stockWarnings.length > 0 && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                Stock shortage detected on{' '}
                {stockWarnings.map((w) => w.product.sku).join(', ')}. Submitting
                will guide you through resolving stock before creating the order.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="grid grid-cols-2 gap-3 md:col-span-7">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="ord-disc">
                  Discount (%)
                </label>
                <input
                  id="ord-disc"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="ord-tax">
                  Tax Rate (%)
                </label>
                <input
                  id="ord-tax"
                  type="number"
                  min="0"
                  max="100"
                  step="0.05"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="ord-notes">
                  Notes
                </label>
                <input
                  id="ord-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery or dock instructions..."
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4 text-sm md:col-span-5">
              <dl className="space-y-1.5 tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <dt>Subtotal</dt>
                  <dd>{formatCurrency(totals.subtotal)}</dd>
                </div>
                <div className="flex justify-between text-slate-600">
                  <dt>Discount ({parsedDiscount}%)</dt>
                  <dd>−{formatCurrency(totals.discountAmount)}</dd>
                </div>
                <div className="flex justify-between text-slate-600">
                  <dt>Tax ({parsedTaxRate}%)</dt>
                  <dd>{formatCurrency(totals.taxAmount)}</dd>
                </div>
                <div className="flex justify-between border-t border-[#e8e7f5] pt-1.5 text-base font-semibold text-navy-900">
                  <dt>Order Total</dt>
                  <dd>{formatCurrency(totals.total)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </form>
      </Modal>

      <StockConflictModal
        open={conflictModalOpen}
        onClose={() => setConflictModalOpen(false)}
        conflicts={conflicts}
        onRetryOrder={attemptCreateOrder}
        onEditSource={() => setConflictModalOpen(false)}
        editSourceLabel="Edit Order Quantities"
      />
    </>
  );
}
