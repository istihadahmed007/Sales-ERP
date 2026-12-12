'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  QUOTE_STATUSES,
  type Quote,
  type QuoteStatus,
} from '@salesflow/shared-types';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { useErp } from '@/features/store/useErp';
import { addDaysISO, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { getNextDocumentNumber } from '@/utils/id';
import {
  calculateLineTotal,
  calculateQuoteTotals,
  getLineItemsStockWarnings,
  validateQuoteInput,
} from './quoteMath';

interface EditableLineItem {
  key: string;
  productId: string;
  quantity: number;
  unitPrice: number;
}

export function QuoteEditorModal({
  open,
  onClose,
  editingQuote,
  prefillCustomerId,
  prefillLeadId,
}: {
  open: boolean;
  onClose: () => void;
  editingQuote?: Quote | null;
  prefillCustomerId?: string;
  prefillLeadId?: string | null;
}) {
  const { db, currency, timezone, addQuote, updateQuote, pushToast } =
    useErp();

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

  const [quoteNumber, setQuoteNumber] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [leadId, setLeadId] = useState<string | null>(null);
  const [owner, setOwner] = useState(defaultOwner);
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [status, setStatus] = useState<QuoteStatus>('Draft');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [taxRate, setTaxRate] = useState(db.settings.defaultTaxRate);
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<EditableLineItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = editingQuote
      ? `edit:${editingQuote.id}`
      : `new:${prefillCustomerId ?? ''}:${prefillLeadId ?? ''}`;
    if (initializedKeyRef.current === initKey) return;
    initializedKeyRef.current = initKey;

    const today = todayISO(undefined, timezone);

    if (editingQuote) {
      setQuoteNumber(editingQuote.quoteNumber);
      setCustomerId(editingQuote.customerId);
      setLeadId(editingQuote.leadId);
      setOwner(editingQuote.owner);
      setIssueDate(editingQuote.issueDate);
      setExpiryDate(editingQuote.expiryDate);
      setStatus(editingQuote.status);
      setDiscountPercent(editingQuote.discountPercent);
      setTaxRate(editingQuote.taxRate);
      setNotes(editingQuote.notes);
      setLineItems(
        editingQuote.lineItems.map((item, idx) => ({
          key: item.id || `line-${idx}`,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        })),
      );
    } else {
      const nextNum = getNextDocumentNumber(
        'QT',
        db.quotes.map((q) => q.quoteNumber),
      );
      const defaultCustomerId =
        prefillCustomerId || sortedCustomers[0]?.id || '';
      const defaultCustomerObj = db.customers.find(
        (c) => c.id === defaultCustomerId,
      );
      const firstProduct = activeProducts[0];
      setQuoteNumber(nextNum);
      setCustomerId(defaultCustomerId);
      setLeadId(prefillLeadId ?? null);
      setOwner(defaultOwner);
      setIssueDate(today);
      setExpiryDate(addDaysISO(today, 14));
      setStatus('Draft');
      setDiscountPercent(0);
      setTaxRate(
        defaultCustomerObj?.taxExempt ? 0 : db.settings.defaultTaxRate,
      );
      setNotes('');
      setLineItems(
        firstProduct
          ? [
              {
                key: 'line-0',
                productId: firstProduct.id,
                quantity: 1,
                unitPrice: firstProduct.unitPrice,
              },
            ]
          : [],
      );
    }
    setErrors({});
    setSaving(false);
  }, [
    open,
    editingQuote,
    prefillCustomerId,
    prefillLeadId,
    timezone,
    defaultOwner,
    db.quotes,
    db.customers,
    db.settings.defaultTaxRate,
    sortedCustomers,
    activeProducts,
  ]);

  const selectedCustomer = useMemo(
    () => db.customers.find((c) => c.id === customerId) ?? null,
    [db.customers, customerId],
  );

  // When changing customer on a new quote, apply tax exempt 0% if marked exempt
  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    const cust = db.customers.find((c) => c.id === nextCustomerId);
    if (cust && !editingQuote) {
      setTaxRate(cust.taxExempt ? 0 : db.settings.defaultTaxRate);
    }
  };

  const totals = useMemo(
    () => calculateQuoteTotals(lineItems, discountPercent, taxRate),
    [lineItems, discountPercent, taxRate],
  );

  const stockWarnings = useMemo(
    () => getLineItemsStockWarnings(lineItems, db.products),
    [lineItems, db.products],
  );

  const addLineItem = () => {
    const unused =
      activeProducts.find(
        (p) => !lineItems.some((item) => item.productId === p.id),
      ) ?? activeProducts[0];
    if (!unused) return;
    setLineItems((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length}`,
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
        quoteNumber,
        issueDate,
        expiryDate,
        discountPercent,
        taxRate,
        lineItems: lineItems.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
        })),
      },
      db.quotes,
      editingQuote?.id,
    );
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        quoteNumber: quoteNumber.trim(),
        customerId,
        leadId,
        owner,
        issueDate,
        expiryDate,
        status,
        discountPercent,
        taxRate,
        notes: notes.trim(),
        lineItems: lineItems.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
        })),
      };
      if (editingQuote) {
        await updateQuote(editingQuote.id, payload);
      } else {
        await addQuote(payload);
      }
      onClose();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not save quote',
        description:
          err instanceof Error ? err.message : 'Unexpected server error.',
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
      title={editingQuote ? `Edit ${editingQuote.quoteNumber}` : 'Create Quote'}
      subtitle="Build a structured quote with automated tax, discount, and live inventory checks."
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
            form="quote-editor-form"
            disabled={saving || missingDependencies}
            className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving
              ? 'Saving…'
              : editingQuote
                ? 'Save Quote Changes'
                : 'Create Quote'}
          </button>
        </>
      }
    >
      {missingDependencies ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {sortedCustomers.length === 0 && (
            <p className="font-medium">
              Add at least one customer before creating a quote.
            </p>
          )}
          {activeProducts.length === 0 && (
            <p className="mt-1 font-medium">
              Add at least one active product in Inventory before creating a
              quote.
            </p>
          )}
        </div>
      ) : (
        <form id="quote-editor-form" onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Quote Number *
              </label>
              <input
                type="text"
                value={quoteNumber}
                onChange={(e) => setQuoteNumber(e.target.value)}
                disabled={Boolean(editingQuote)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none disabled:bg-[#f7f7fc] disabled:text-[#64657e]"
              />
              {errors.quoteNumber && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.quoteNumber}
                </p>
              )}
            </div>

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
              {selectedCustomer?.taxExempt && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                  Tax-exempt customer account
                </p>
              )}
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
                Issue Date *
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              />
              {errors.issueDate && (
                <p className="mt-1 text-xs text-rose-600">{errors.issueDate}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Expiry Date *
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              />
              {errors.expiryDate && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.expiryDate}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as QuoteStatus)}
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              >
                {QUOTE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-navy-900">
                Line Items
              </h3>
              <button
                type="button"
                onClick={addLineItem}
                className="inline-flex items-center gap-1 rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Product
              </button>
            </div>

            {errors.lineItems && (
              <p className="text-xs text-rose-600">{errors.lineItems}</p>
            )}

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
                    const lineTotal = calculateLineTotal(
                      item.quantity,
                      item.unitPrice,
                    );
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
                                {p.name} ({p.sku}) · Stock: {p.stockQuantity}{' '}
                                {p.unit}
                              </option>
                            ))}
                            {product && !product.active && (
                              <option value={product.id}>
                                {product.name} ({product.sku}) [Inactive]
                              </option>
                            )}
                          </select>
                          {product && (
                            <p className="mt-0.5 text-[11px] text-[#8a8ba6]">
                              Standard: {formatCurrency(product.unitPrice, currency)}{' '}
                              / {product.unit}
                            </p>
                          )}
                          {errors[`line_${idx}_product`] && (
                            <p className="mt-0.5 text-xs text-rose-600">
                              {errors[`line_${idx}_product`]}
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
                          {errors[`line_${idx}_price`] && (
                            <p className="mt-0.5 text-right text-xs text-rose-600">
                              {errors[`line_${idx}_price`]}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-navy-900">
                          {formatCurrency(lineTotal, currency)}
                        </td>
                        <td className="px-2 py-2 text-center align-top">
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLine(item.key)}
                              aria-label="Remove line item"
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

          {stockWarnings.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">
                  Stock advisory (quotes remain allowed):
                </p>
                <p className="mt-0.5">
                  {stockWarnings
                    .map(
                      (w) =>
                        `${w.product.name} (${w.requested} requested vs ${w.available} on hand)`,
                    )
                    .join(' · ')}
                </p>
              </div>
            </div>
          )}

          {/* Discount, Tax & Totals */}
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
                  Quote Terms / Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery schedule, validity terms, or buyer notes..."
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
                <span>Total Quote</span>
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
