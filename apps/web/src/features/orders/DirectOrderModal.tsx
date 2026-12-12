'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import {
  calculateLineTotal,
  calculateQuoteTotals,
  validateQuoteInput,
} from '@/features/quotes/quoteMath';
import { useErp } from '@/features/store/useErp';
import { todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { checkStockAvailability, type StockConflict } from './orderService';

interface EditableLineItem {
  key: string;
  productId: string;
  quantity: number;
  unitPrice: number;
}

export function DirectOrderModal({
  open,
  onClose,
  prefillCustomerId,
  onStockConflict,
}: {
  open: boolean;
  onClose: () => void;
  prefillCustomerId?: string;
  onStockConflict: (conflicts: StockConflict[]) => void;
}) {
  const { db, currency, timezone, createDirectOrder, pushToast } = useErp();

  const activeProducts = useMemo(
    () =>
      db.products
        .filter((p) => p.active)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [db.products],
  );

  const sortedCustomers = useMemo(
    () =>
      [...db.customers].sort((a, b) =>
        (a.companyName || a.name).localeCompare(b.companyName || b.name),
      ),
    [db.customers],
  );

  const defaultOwner =
    db.settings.currentUser || db.settings.reps[0] || 'Sales Team';

  const [customerId, setCustomerId] = useState('');
  const [owner, setOwner] = useState(defaultOwner);
  const [orderDate, setOrderDate] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [taxRate, setTaxRate] = useState(db.settings.defaultTaxRate);
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<EditableLineItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const today = todayISO(undefined, timezone);
    const defaultCustId = prefillCustomerId || sortedCustomers[0]?.id || '';
    const cust = db.customers.find((c) => c.id === defaultCustId);
    const firstProduct = activeProducts[0];

    setCustomerId(defaultCustId);
    setOwner(defaultOwner);
    setOrderDate(today);
    setDiscountPercent(0);
    setTaxRate(cust?.taxExempt ? 0 : db.settings.defaultTaxRate);
    setNotes('');
    setLineItems(
      firstProduct
        ? [
            {
              key: 'order-line-0',
              productId: firstProduct.id,
              quantity: 1,
              unitPrice: firstProduct.unitPrice,
            },
          ]
        : [],
    );
    setErrors({});
    setSaving(false);
  }, [
    open,
    prefillCustomerId,
    timezone,
    defaultOwner,
    db.customers,
    db.settings.defaultTaxRate,
    sortedCustomers,
    activeProducts,
  ]);

  const handleCustomerChange = (nextId: string) => {
    setCustomerId(nextId);
    const cust = db.customers.find((c) => c.id === nextId);
    if (cust) {
      setTaxRate(cust.taxExempt ? 0 : db.settings.defaultTaxRate);
    }
  };

  const totals = useMemo(
    () => calculateQuoteTotals(lineItems, discountPercent, taxRate),
    [lineItems, discountPercent, taxRate],
  );

  const stockCheck = useMemo(() => {
    const mapped = lineItems.map((l) => {
      const p = db.products.find((prod) => prod.id === l.productId);
      return {
        productId: l.productId,
        sku: p?.sku ?? '',
        productName: p?.name ?? '',
        unit: p?.unit ?? 'unit',
        quantity: l.quantity,
      };
    });
    return checkStockAvailability(mapped, db.products);
  }, [lineItems, db.products]);

  const addLine = () => {
    const unused =
      activeProducts.find(
        (p) => !lineItems.some((item) => item.productId === p.id),
      ) ?? activeProducts[0];
    if (!unused) return;
    setLineItems((prev) => [
      ...prev,
      {
        key: `order-line-${Date.now()}-${prev.length}`,
        productId: unused.id,
        quantity: 1,
        unitPrice: unused.unitPrice,
      },
    ]);
  };

  const updateLine = (
    key: string,
    patch: Partial<{ productId: string; quantity: number; unitPrice: number }>,
  ) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        if (patch.productId && patch.productId !== item.productId) {
          const prod = db.products.find((p) => p.id === patch.productId);
          return {
            ...item,
            productId: patch.productId,
            unitPrice: prod ? prod.unitPrice : item.unitPrice,
          };
        }
        return { ...item, ...patch };
      }),
    );
  };

  const removeLine = (key: string) => {
    setLineItems((prev) => prev.filter((item) => item.key !== key));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateQuoteInput(
      {
        customerId,
        quoteNumber: 'SO-TEMP',
        issueDate: orderDate,
        expiryDate: orderDate,
        discountPercent,
        taxRate,
        lineItems: lineItems.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
        })),
      },
      [],
    );
    delete validationErrors.quoteNumber;
    if (!orderDate) validationErrors.orderDate = 'Order date is required.';
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (!stockCheck.ok) {
      onStockConflict(stockCheck.conflicts);
      return;
    }

    setSaving(true);
    try {
      const result = await createDirectOrder({
        customerId,
        owner,
        orderDate,
        discountPercent,
        taxRate,
        notes: notes.trim(),
        lineItems: lineItems.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
        })),
      });
      if (result.ok) {
        onClose();
      } else if (result.conflicts && result.conflicts.length > 0) {
        onStockConflict(result.conflicts);
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not create order',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const missingDependencies =
    sortedCustomers.length === 0 || activeProducts.length === 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Direct Sales Order"
      subtitle="Inventory is checked and allocated atomically in PostgreSQL when confirmed."
      size="xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl border border-[#dfdef0] bg-white px-4 py-2 text-sm font-medium text-[#4e4f68] hover:bg-lavender-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="direct-order-form"
            disabled={saving || missingDependencies}
            className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? 'Allocating Stock…' : 'Confirm Order & Allocate Stock'}
          </button>
        </>
      }
    >
      {missingDependencies ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Add at least one customer and one active product in Inventory before
          placing an order.
        </div>
      ) : (
        <form id="direct-order-form" onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Customer *
              </label>
              <select
                value={customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              >
                {sortedCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName || c.name} ({c.accountCode})
                  </option>
                ))}
              </select>
              {errors.customerId && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.customerId}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Owner
              </label>
              <select
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              >
                {Array.from(
                  new Set([...db.settings.reps, defaultOwner, owner].filter(Boolean)),
                ).map((rep) => (
                  <option key={rep} value={rep}>
                    {rep}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Order Date *
              </label>
              <input
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              />
              {errors.orderDate && (
                <p className="mt-1 text-xs text-rose-600">{errors.orderDate}</p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-navy-900">
                Order Line Items
              </h3>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Item
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#e6e5f5]">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-[#f7f7fc] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                  <tr>
                    <th className="px-3 py-2.5">Product</th>
                    <th className="w-28 px-3 py-2.5 text-right">Qty</th>
                    <th className="w-32 px-3 py-2.5 text-right">Unit Price</th>
                    <th className="w-32 px-3 py-2.5 text-right">Line Total</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ececf7]">
                  {lineItems.map((item, idx) => {
                    const product = db.products.find(
                      (p) => p.id === item.productId,
                    );
                    const overStock =
                      product && item.quantity > product.stockQuantity;
                    return (
                      <tr key={item.key} className="bg-white">
                        <td className="px-3 py-2">
                          <select
                            value={item.productId}
                            onChange={(e) =>
                              updateLine(item.key, {
                                productId: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-[#dfdef0] bg-white px-2.5 py-1.5 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
                          >
                            {activeProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.sku}) · On hand: {p.stockQuantity}{' '}
                                {p.unit}
                              </option>
                            ))}
                          </select>
                          {overStock && (
                            <p className="mt-0.5 text-xs font-medium text-rose-600">
                              Exceeds available stock ({product.stockQuantity}{' '}
                              {product.unit})
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={item.quantity}
                            onChange={(e) =>
                              updateLine(item.key, {
                                quantity: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-full rounded-lg border border-[#dfdef0] px-2.5 py-1.5 text-right text-sm tabular-nums text-navy-900 focus:border-lavender-500 focus:outline-none"
                          />
                          {errors[`line_${idx}_qty`] && (
                            <p className="mt-0.5 text-right text-xs text-rose-600">
                              {errors[`line_${idx}_qty`]}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) =>
                              updateLine(item.key, {
                                unitPrice: Number.parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-full rounded-lg border border-[#dfdef0] px-2.5 py-1.5 text-right text-sm tabular-nums text-navy-900 focus:border-lavender-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-navy-900">
                          {formatCurrency(
                            calculateLineTotal(item.quantity, item.unitPrice),
                            currency,
                          )}
                        </td>
                        <td className="px-2 py-2 text-center align-top">
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLine(item.key)}
                              aria-label="Remove item"
                              className="rounded-lg p-1.5 text-[#8a8ba6] hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {!stockCheck.ok && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>
                Insufficient inventory for {stockCheck.conflicts.length} item(s).
                Submitting will display full shortage details without modifying
                stock.
              </span>
            </div>
          )}

          {stockCheck.ok && stockCheck.projectedLowStock.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Low stock after allocation:{' '}
                {stockCheck.projectedLowStock
                  .map(
                    (w) =>
                      `${w.product.name} (${w.remaining} ${w.product.unit} left vs reorder ${w.product.reorderLevel})`,
                  )
                  .join(' · ')}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#ececf7] bg-[#fafafe] p-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#52536b]">
                    Discount (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={discountPercent}
                    onChange={(e) =>
                      setDiscountPercent(Number.parseFloat(e.target.value) || 0)
                    }
                    className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm tabular-nums text-navy-900 focus:border-lavender-500 focus:outline-none"
                  />
                  {errors.discountPercent && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.discountPercent}
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#52536b]">
                    Tax Rate (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={taxRate}
                    onChange={(e) =>
                      setTaxRate(Number.parseFloat(e.target.value) || 0)
                    }
                    className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm tabular-nums text-navy-900 focus:border-lavender-500 focus:outline-none"
                  />
                  {errors.taxRate && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.taxRate}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52536b]">
                  Order Notes / PO Reference
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Buyer PO number, warehouse instructions..."
                  className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#e6e5f5] bg-white p-4 text-sm">
              <div className="flex justify-between text-[#64657e]">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium text-navy-900">
                  {formatCurrency(totals.subtotal, currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64657e]">
                <span>Discount ({discountPercent}%)</span>
                <span className="tabular-nums text-rose-600">
                  -{formatCurrency(totals.discountAmount, currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#64657e]">
                <span>Tax ({taxRate}%)</span>
                <span className="tabular-nums font-medium text-navy-900">
                  {formatCurrency(totals.taxAmount, currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#ececf7] pt-2 text-base font-bold text-navy-900">
                <span>Order Total</span>
                <span className="tabular-nums">
                  {formatCurrency(totals.total, currency)}
                </span>
              </div>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
