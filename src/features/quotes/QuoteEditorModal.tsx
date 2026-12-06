import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import {
  QUOTE_STATUSES,
  type DocumentLineItem,
  type Quote,
  type QuoteStatus,
} from '../../types/erp';
import { addDaysISO, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { createId, getNextDocumentNumber } from '../../utils/id';
import {
  calculateLineTotal,
  calculateQuoteTotals,
  getLineItemsStockWarnings,
  validateQuoteInput,
} from './quoteMath';
import { useErp, type QuoteInput } from '../store/useErp';

interface QuoteEditorModalProps {
  open: boolean;
  onClose: () => void;
  editingQuote?: Quote | null;
  defaultCustomerId?: string | null;
  defaultLeadId?: string | null;
}

export function QuoteEditorModal({
  open,
  onClose,
  editingQuote,
  defaultCustomerId,
  defaultLeadId,
}: QuoteEditorModalProps) {
  if (!open) return null;
  return (
    <QuoteEditorContent
      key={editingQuote?.id ?? `new-${defaultCustomerId ?? 'default'}`}
      onClose={onClose}
      editingQuote={editingQuote}
      defaultCustomerId={defaultCustomerId}
      defaultLeadId={defaultLeadId}
    />
  );
}

function QuoteEditorContent({
  onClose,
  editingQuote,
  defaultCustomerId,
  defaultLeadId,
}: {
  onClose: () => void;
  editingQuote?: Quote | null;
  defaultCustomerId?: string | null;
  defaultLeadId?: string | null;
}) {
  const { db, addQuote, updateQuote } = useErp();

  const activeProducts = useMemo(
    () => db.products.filter((p) => p.active),
    [db.products],
  );

  const initialCustomerId =
    editingQuote?.customerId ?? defaultCustomerId ?? db.customers[0]?.id ?? '';
  const initialCustomer = db.customers.find((c) => c.id === initialCustomerId);
  const firstProd = activeProducts[0];
  const today = todayISO();

  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [quoteNumber, setQuoteNumber] = useState(
    editingQuote?.quoteNumber ??
      getNextDocumentNumber(
        'QT',
        db.quotes.map((q) => q.quoteNumber),
      ),
  );
  const [owner, setOwner] = useState(
    editingQuote?.owner ??
      initialCustomer?.assignedRep ??
      (db.settings.currentUser !== 'Sales Manager'
        ? db.settings.currentUser
        : (db.settings.reps[0] ?? 'Maya Lin')),
  );
  const [issueDate, setIssueDate] = useState(editingQuote?.issueDate ?? today);
  const [expiryDate, setExpiryDate] = useState(
    editingQuote?.expiryDate ?? addDaysISO(today, 30),
  );
  const [status, setStatus] = useState<QuoteStatus>(
    editingQuote?.status ?? 'Draft',
  );
  const [discountPercent, setDiscountPercent] = useState(
    editingQuote ? String(editingQuote.discountPercent) : '0',
  );
  const [taxRate, setTaxRate] = useState(
    editingQuote
      ? String(editingQuote.taxRate)
      : initialCustomer?.taxExempt
        ? '0'
        : String(db.settings.defaultTaxRate),
  );
  const [notes, setNotes] = useState(editingQuote?.notes ?? '');
  const [lineItems, setLineItems] = useState<DocumentLineItem[]>(() =>
    editingQuote
      ? editingQuote.lineItems.map((li) => ({ ...li }))
      : firstProd
        ? [
            {
              id: createId('ql'),
              productId: firstProd.id,
              sku: firstProd.sku,
              productName: firstProd.name,
              unit: firstProd.unit,
              quantity: 5,
              unitPrice: firstProd.unitPrice,
              lineTotal: calculateLineTotal(5, firstProd.unitPrice),
            },
          ]
        : [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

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

  const discountThreshold =
    db.settings.automation.quoteDiscountThresholdPercent;
  const exceedsDiscountThreshold =
    db.settings.automation.enableHighDiscountManagerAlert &&
    parsedDiscount > discountThreshold;

  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    if (!editingQuote) {
      const cust = db.customers.find((c) => c.id === nextCustomerId);
      if (cust) {
        setOwner(cust.assignedRep);
        setTaxRate(cust.taxExempt ? '0' : String(db.settings.defaultTaxRate));
      }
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

  const handleLineQtyChange = (idx: number, rawQty: string) => {
    const qty = Number(rawQty);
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

  const handleLinePriceChange = (idx: number, rawPrice: string) => {
    const price = Number(rawPrice);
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

  const addLineRow = () => {
    const fallbackProd =
      activeProducts.find(
        (p) => !lineItems.some((li) => li.productId === p.id),
      ) ?? activeProducts[0];
    if (!fallbackProd) return;
    setLineItems((prev) => [
      ...prev,
      {
        id: createId('ql'),
        productId: fallbackProd.id,
        sku: fallbackProd.sku,
        productName: fallbackProd.name,
        unit: fallbackProd.unit,
        quantity: 1,
        unitPrice: fallbackProd.unitPrice,
        lineTotal: calculateLineTotal(1, fallbackProd.unitPrice),
      },
    ]);
  };

  const removeLineRow = (idx: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const validation = validateQuoteInput(
      {
        customerId,
        quoteNumber,
        issueDate,
        expiryDate,
        discountPercent: parsedDiscount,
        taxRate: parsedTaxRate,
        lineItems,
      },
      db.quotes,
      editingQuote?.id,
    );

    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    const cleanLines = lineItems.map((li) => ({
      ...li,
      lineTotal: calculateLineTotal(li.quantity, li.unitPrice),
    }));

    const payload: QuoteInput = {
      quoteNumber,
      customerId,
      leadId: editingQuote?.leadId ?? defaultLeadId ?? null,
      owner,
      issueDate,
      expiryDate,
      status,
      lineItems: cleanLines,
      discountPercent: parsedDiscount,
      taxRate: parsedTaxRate,
      notes,
    };

    if (editingQuote) {
      updateQuote(editingQuote.id, payload);
    } else {
      addQuote(payload);
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editingQuote ? `Edit Quote — ${editingQuote.quoteNumber}` : 'Create Wholesale Quote'}
      subtitle="Select products from inventory, review stock levels, and calculate discounts & tax."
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
            form="quote-editor-form"
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
          >
            {editingQuote ? 'Save Quote' : 'Create Quote'}
          </button>
        </>
      }
    >
      <form id="quote-editor-form" onSubmit={handleSubmit} className="space-y-5">
        {exceedsDiscountThreshold && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">
                Manager Approval Alert: High Discount ({parsedDiscount}%)
              </p>
              <p className="mt-0.5">
                Discount exceeds the configured {discountThreshold}% threshold.
                Saving will flag this quote for manager review.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-customer">
              Customer *
            </label>
            <select
              id="qt-customer"
              value={customerId}
              onChange={(e) => handleCustomerChange(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="">Select customer...</option>
              {db.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.companyName || c.name} ({c.accountCode})
                  {c.taxExempt ? ' — Tax Exempt' : ''}
                </option>
              ))}
            </select>
            {errors.customerId && (
              <p className="mt-1 text-xs text-rose-600">{errors.customerId}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-number">
              Quote Number *
            </label>
            <input
              id="qt-number"
              type="text"
              value={quoteNumber}
              onChange={(e) => setQuoteNumber(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 font-mono text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.quoteNumber && (
              <p className="mt-1 text-xs text-rose-600">{errors.quoteNumber}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-issue">
              Issue Date *
            </label>
            <input
              id="qt-issue"
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.issueDate && (
              <p className="mt-1 text-xs text-rose-600">{errors.issueDate}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-expiry">
              Expiry Date *
            </label>
            <input
              id="qt-expiry"
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.expiryDate && (
              <p className="mt-1 text-xs text-rose-600">{errors.expiryDate}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-status">
                Status
              </label>
              <select
                id="qt-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as QuoteStatus)}
                className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                {QUOTE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-owner">
                Rep
              </label>
              <select
                id="qt-owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              >
                {db.settings.reps.map((rep) => (
                  <option key={rep} value={rep}>
                    {rep}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Line Items */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Line Items
            </h3>
            <button
              type="button"
              onClick={addLineRow}
              className="inline-flex items-center gap-1 rounded-lg border border-[#deddf0] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Line
            </button>
          </div>

          {errors.lineItems && (
            <p className="text-xs text-rose-600">{errors.lineItems}</p>
          )}

          <div className="overflow-x-auto rounded-xl border border-[#e8e7f5]">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Product (Stock)</th>
                  <th className="w-24 px-3 py-2.5 text-right">Qty</th>
                  <th className="w-32 px-3 py-2.5 text-right">Unit Price ($)</th>
                  <th className="w-28 px-3 py-2.5 text-right">Line Total</th>
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {lineItems.map((item, idx) => {
                  const prod = db.products.find((p) => p.id === item.productId);
                  const lowStock = prod && item.quantity > prod.stockQuantity;
                  return (
                    <tr key={item.id}>
                      <td className="px-3 py-2">
                        <select
                          aria-label={`Line ${idx + 1} product`}
                          value={item.productId}
                          onChange={(e) =>
                            handleProductChange(idx, e.target.value)
                          }
                          className="w-full min-w-52 rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
                        >
                          {db.products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.sku} — {p.name} ({p.stockQuantity} avail.)
                            </option>
                          ))}
                        </select>
                        {lowStock && (
                          <p className="mt-1 text-[11px] font-medium text-amber-700">
                            Exceeds current stock ({prod.stockQuantity}{' '}
                            {prod.unit} on hand)
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label={`Line ${idx + 1} quantity`}
                          value={item.quantity}
                          onChange={(e) =>
                            handleLineQtyChange(idx, e.target.value)
                          }
                          className="w-full rounded-lg border border-[#deddf0] px-2 py-1.5 text-right text-xs tabular-nums focus:border-lavender-500 focus:outline-hidden"
                        />
                        {errors[`line_${idx}_qty`] && (
                          <p className="mt-0.5 text-[10px] text-rose-600">
                            {errors[`line_${idx}_qty`]}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Line ${idx + 1} unit price`}
                          value={item.unitPrice}
                          onChange={(e) =>
                            handleLinePriceChange(idx, e.target.value)
                          }
                          className="w-full rounded-lg border border-[#deddf0] px-2 py-1.5 text-right text-xs tabular-nums focus:border-lavender-500 focus:outline-hidden"
                        />
                        {errors[`line_${idx}_price`] && (
                          <p className="mt-0.5 text-[10px] text-rose-600">
                            {errors[`line_${idx}_price`]}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-navy-900 tabular-nums">
                        {formatCurrency(
                          calculateLineTotal(item.quantity, item.unitPrice),
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeLineRow(idx)}
                          disabled={lineItems.length <= 1}
                          aria-label={`Remove line ${idx + 1}`}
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
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <strong>Inventory Notice:</strong>{' '}
              {stockWarnings
                .map(
                  (w) =>
                    `${w.product.sku} requests ${w.requested} vs ${w.available} available`,
                )
                .join(' • ')}
              . Quote can be saved, but converting to an order will require
              sufficient stock.
            </div>
          )}
        </div>

        {/* Discount, Tax & Summary */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="space-y-3 md:col-span-7">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-discount">
                  Discount (%)
                </label>
                <input
                  id="qt-discount"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
                />
                {errors.discountPercent && (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.discountPercent}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-tax">
                  Tax Rate (%)
                </label>
                <input
                  id="qt-tax"
                  type="number"
                  min="0"
                  max="100"
                  step="0.05"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
                />
                {errors.taxRate && (
                  <p className="mt-1 text-xs text-rose-600">{errors.taxRate}</p>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="qt-notes">
                Terms &amp; Notes
              </label>
              <textarea
                id="qt-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery window, palletization specs, freight notes..."
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4 text-sm md:col-span-5">
            <dl className="space-y-2 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd>{formatCurrency(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Discount ({parsedDiscount}%)</dt>
                <dd className="text-emerald-700">
                  −{formatCurrency(totals.discountAmount)}
                </dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Tax ({parsedTaxRate}%)</dt>
                <dd>{formatCurrency(totals.taxAmount)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#e8e7f5] pt-2 text-base font-semibold text-navy-900">
                <dt>Total</dt>
                <dd>{formatCurrency(totals.total)}</dd>
              </div>
            </dl>
          </div>
        </div>
      </form>
    </Modal>
  );
}
