'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  GitBranch,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  CrmLead,
  CrmParty,
  TenantMemberRecord,
} from '@/lib/crm-client';
import { formatMoney, todayDateInput } from '@/lib/accounting-client';
import {
  PriceListRecord,
  ProductRecord,
  SupplierRecord,
  TaxRateRecord,
  WarehouseRecord,
} from '@/lib/operations-client';
import {
  SalesDeliveryRecord,
  SalesOrderRecord,
  SalesPagedCollection,
  SalesPaginationMap,
  SalesQuotationRecord,
} from '@/lib/sales-client';
import { PaginationControls } from './pagination-controls';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  currency: string;
  parties: CrmParty[];
  leads: CrmLead[];
  members: TenantMemberRecord[];
  products: ProductRecord[];
  priceLists: PriceListRecord[];
  taxRates: TaxRateRecord[];
  warehouses: WarehouseRecord[];
  suppliers?: SupplierRecord[];
  quotations: SalesQuotationRecord[];
  orders: SalesOrderRecord[];
  deliveries: SalesDeliveryRecord[];
  pagination?: Partial<SalesPaginationMap>;
  onPageChange?: (collection: SalesPagedCollection, page: number) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onPrintDocument: (kind: 'quotation', id: string) => Promise<void>;
}

interface DraftLine {
  productId: string;
  variantId: string;
  taxRateId: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
}

function futureDateInput(daysAhead: number): string {
  const d = new Date(todayDateInput());
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

const QUOTE_BADGE: Record<SalesQuotationRecord['status'], string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  PENDING_APPROVAL: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-800',
  CONVERTED: 'bg-teal-100 text-teal-800',
  EXPIRED: 'bg-slate-200 text-slate-600',
  SUPERSEDED: 'bg-slate-100 text-slate-400 line-through',
};

const ORDER_BADGE: Record<SalesOrderRecord['status'], string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  CONFIRMED: 'bg-indigo-100 text-indigo-800',
  PARTIALLY_DELIVERED: 'bg-amber-100 text-amber-800',
  DELIVERED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-rose-100 text-rose-800',
  COMPLETED: 'bg-teal-100 text-teal-800',
};

function LineItemsEditor({
  products,
  taxRates,
  lines,
  onChange,
}: {
  products: ProductRecord[];
  taxRates: TaxRateRecord[];
  lines: DraftLine[];
  onChange: (next: DraftLine[]) => void;
}) {
  function updateLine(index: number, patch: Partial<DraftLine>) {
    const next = lines.map((line, i) => {
      if (i !== index) return line;
      const updated = { ...line, ...patch };
      if (patch.productId !== undefined) {
        const prod = products.find((p) => p.id === patch.productId);
        updated.variantId = '';
        updated.unitPrice = prod ? String(prod.sellingPrice) : '';
        updated.taxRateId = prod?.taxRateId ?? '';
      }
      if (patch.variantId !== undefined && patch.variantId) {
        const prod = products.find((p) => p.id === updated.productId);
        const variant = prod?.variants?.find((v) => v.id === patch.variantId);
        if (variant) updated.unitPrice = String(variant.sellingPrice);
      }
      return updated;
    });
    onChange(next);
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-center justify-between text-xs font-medium text-slate-700">
        <span>Document Line Items ({lines.length})</span>
        <button
          type="button"
          onClick={() =>
            onChange([
              ...lines,
              {
                productId: products[0]?.id ?? '',
                variantId: '',
                taxRateId: products[0]?.taxRateId ?? '',
                quantity: '1',
                unitPrice: products[0] ? String(products[0].sellingPrice) : '',
                discountPercent: '0',
              },
            ])
          }
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:bg-slate-100"
        >
          <Plus className="h-3 w-3" />
          <span>Add Line</span>
        </button>
      </div>
      {lines.map((line, idx) => {
        const product = products.find((p) => p.id === line.productId);
        return (
          <div key={idx} className="grid gap-1.5 sm:grid-cols-12 text-xs">
            <select
              required
              value={line.productId}
              onChange={(e) => updateLine(idx, { productId: e.target.value })}
              className="rounded border border-slate-300 bg-white px-2 py-1 sm:col-span-4"
            >
              <option value="">Select Product / Service...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name} ({Number(p.sellingPrice).toFixed(2)})
                </option>
              ))}
            </select>
            <select
              value={line.variantId}
              disabled={!product?.variants?.length}
              onChange={(e) => updateLine(idx, { variantId: e.target.value })}
              className="rounded border border-slate-300 bg-white px-2 py-1 sm:col-span-2 disabled:opacity-50"
            >
              <option value="">Default variant</option>
              {(product?.variants ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <input
              required
              type="number"
              min="0.001"
              step="0.001"
              placeholder="Qty"
              value={line.quantity}
              onChange={(e) => updateLine(idx, { quantity: e.target.value })}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono sm:col-span-1"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Price"
              value={line.unitPrice}
              onChange={(e) => updateLine(idx, { unitPrice: e.target.value })}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono sm:col-span-2"
            />
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              placeholder="Disc %"
              value={line.discountPercent}
              onChange={(e) => updateLine(idx, { discountPercent: e.target.value })}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono sm:col-span-1"
            />
            <div className="flex items-center gap-1 sm:col-span-2">
              <select
                value={line.taxRateId}
                onChange={(e) => updateLine(idx, { taxRateId: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1"
              >
                <option value="">No Tax</option>
                {taxRates.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} ({Number(tr.ratePercent)}%)
                  </option>
                ))}
              </select>
              {lines.length > 1 && (
                <button
                  type="button"
                  onClick={() => onChange(lines.filter((_, i) => i !== idx))}
                  className="rounded p-1 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SalesPipelineTab({
  accessToken,
  tenantId,
  companyId,
  currency,
  parties,
  leads,
  members,
  products,
  priceLists,
  taxRates,
  warehouses,
  quotations,
  orders,
  deliveries,
  pagination,
  onPageChange,
  onRefresh,
  onNotify,
  onPrintDocument,
}: Props) {
  const customers = parties.filter((p) => p.partyType === 'CUSTOMER' || p.partyType === 'BOTH');
  const [busy, setBusy] = useState(false);

  // Composer mode toggle (Quotation vs Direct Order)
  const [docMode, setDocMode] = useState<'quotation' | 'order'>('quotation');
  const [customerId, setCustomerId] = useState('');
  const [leadId, setLeadId] = useState('');
  const [salespersonUserId, setSalespersonUserId] = useState('');
  const [priceListId, setPriceListId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [validUntil, setValidUntil] = useState(() => futureDateInput(14));
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [submitForApproval, setSubmitForApproval] = useState(true);
  const [shippingAddress, setShippingAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { productId: '', variantId: '', taxRateId: '', quantity: '1', unitPrice: '', discountPercent: '0' },
  ]);

  // Inline revision / rejection state
  const [revisingQuote, setRevisingQuote] = useState<SalesQuotationRecord | null>(null);
  const [reviseDiscountPct, setReviseDiscountPct] = useState('5');
  const [reviseNote, setReviseNote] = useState('');

  const [rejectingQuoteId, setRejectingQuoteId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Delivery scheduler state
  const [deliveryOrderId, setDeliveryOrderId] = useState('');
  const [deliveryWarehouseId, setDeliveryWarehouseId] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [dispatchImmediately, setDispatchImmediately] = useState(false);

  const effectiveCustomerId = customerId || customers[0]?.id || '';
  const effectiveWarehouseId =
    warehouseId || warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id || '';

  async function handleCreateDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId || !effectiveCustomerId) {
      onNotify('Select a customer first.', 'err');
      return;
    }
    const cleanLines = lines
      .filter((l) => l.productId)
      .map((l) => ({
        productId: l.productId,
        variantId: l.variantId || undefined,
        taxRateId: l.taxRateId || undefined,
        quantity: Number(l.quantity),
        unitPrice: l.unitPrice !== '' ? Number(l.unitPrice) : undefined,
        discountPercent: l.discountPercent !== '' ? Number(l.discountPercent) : 0,
      }));
    if (cleanLines.length === 0) {
      onNotify('Add at least one valid product line.', 'err');
      return;
    }

    setBusy(true);
    try {
      if (docMode === 'quotation') {
        await apiRequest(accessToken, `/tenants/${tenantId}/sales/quotations`, {
          method: 'POST',
          body: JSON.stringify({
            companyId,
            customerId: effectiveCustomerId,
            leadId: leadId || undefined,
            salespersonUserId: salespersonUserId || undefined,
            priceListId: priceListId || undefined,
            warehouseId: effectiveWarehouseId || undefined,
            validUntil,
            currency,
            requiresApproval,
            submitForApproval: requiresApproval ? submitForApproval : false,
            notes: notes || undefined,
            lines: cleanLines,
          }),
        });
        onNotify('Sales quotation created.');
      } else {
        await apiRequest(accessToken, `/tenants/${tenantId}/sales/orders`, {
          method: 'POST',
          body: JSON.stringify({
            companyId,
            customerId: effectiveCustomerId,
            leadId: leadId || undefined,
            salespersonUserId: salespersonUserId || undefined,
            priceListId: priceListId || undefined,
            warehouseId: effectiveWarehouseId || undefined,
            currency,
            shippingAddress: shippingAddress || undefined,
            notes: notes || undefined,
            lines: cleanLines,
          }),
        });
        onNotify('Sales order created in DRAFT.');
      }
      setNotes('');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create document', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function runAction(path: string, body: unknown, msg: string) {
    setBusy(true);
    try {
      await apiRequest(accessToken, path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onNotify(msg);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Operation failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleReviseSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!revisingQuote) return;
    const disc = Number(reviseDiscountPct || 0);
    await runAction(
      `/tenants/${tenantId}/sales/quotations/${revisingQuote.id}/revise`,
      {
        notes: reviseNote || undefined,
        requiresApproval: true,
        submitForApproval: true,
        lines: revisingQuote.items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId || undefined,
          taxRateId: item.taxRateId || undefined,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          discountPercent: disc,
        })),
      },
      `Quotation ${revisingQuote.quotationNumber} revised cleanly.`,
    );
    setRevisingQuote(null);
    setReviseNote('');
  }

  async function handleScheduleDelivery(e: React.FormEvent) {
    e.preventDefault();
    const targetOrderId =
      deliveryOrderId ||
      orders.find((o) => o.status === 'CONFIRMED' || o.status === 'PARTIALLY_DELIVERED')?.id ||
      '';
    if (!targetOrderId) {
      onNotify('Select a confirmed sales order.', 'err');
      return;
    }
    await runAction(
      `/tenants/${tenantId}/sales/deliveries`,
      {
        salesOrderId: targetOrderId,
        warehouseId: deliveryWarehouseId || effectiveWarehouseId || undefined,
        carrierName: carrierName || undefined,
        trackingNumber: trackingNumber || undefined,
        dispatchImmediately,
      },
      dispatchImmediately
        ? 'Delivery created, dispatched & inventory issued.'
        : 'Delivery scheduled.',
    );
    setCarrierName('');
    setTrackingNumber('');
  }

  return (
    <div className="space-y-6">
      {/* Unified Quotation / Sales Order Composer */}
      <form
        onSubmit={handleCreateDocument}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FilePlus2 className="h-4 w-4 text-teal-700" />
            <span>Create Sales Quotation or Sales Order</span>
          </h3>
          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDocMode('quotation')}
              className={`rounded-md px-3 py-1 font-medium ${
                docMode === 'quotation' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Sales Quotation
            </button>
            <button
              type="button"
              onClick={() => setDocMode('order')}
              className={`rounded-md px-3 py-1 font-medium ${
                docMode === 'order' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Direct Sales Order
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
          <label className="block sm:col-span-2">
            <span className="text-[11px] font-medium text-slate-600">Customer *</span>
            <select
              required
              value={effectiveCustomerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600">CRM Lead (opt)</span>
            <select
              value={leadId}
              onChange={(e) => setLeadId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">No lead link</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} · {l.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600">Salesperson</span>
            <select
              value={salespersonUserId}
              onChange={(e) => setSalespersonUserId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Current User</option>
              {members.map((m) => (
                <option key={m.id} value={m.userId}>
                  {m.user.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600">Price List</span>
            <select
              value={priceListId}
              onChange={(e) => setPriceListId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Catalog Base Price</option>
              {priceLists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.code} · {pl.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600">Fulfillment Warehouse</span>
            <select
              value={effectiveWarehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">None / Service</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <LineItemsEditor
          products={products}
          taxRates={taxRates}
          lines={lines}
          onChange={setLines}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            {docMode === 'quotation' ? (
              <>
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-600">Valid Until</span>
                  <input
                    required
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="rounded border border-slate-300 px-2 py-1"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={requiresApproval}
                    onChange={(e) => setRequiresApproval(e.target.checked)}
                  />
                  <span>Requires Approval</span>
                </label>
                {requiresApproval && (
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={submitForApproval}
                      onChange={(e) => setSubmitForApproval(e.target.checked)}
                    />
                    <span>Submit Immediately</span>
                  </label>
                )}
              </>
            ) : (
              <input
                placeholder="Shipping address (optional)"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                className="w-64 rounded border border-slate-300 px-2.5 py-1"
              />
            )}
            <input
              placeholder="Commercial notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-56 rounded border border-slate-300 px-2.5 py-1"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {docMode === 'quotation' ? 'Create Quotation' : 'Create Sales Order'}
          </button>
        </div>
      </form>

      {/* Inline Revision Modal Bar */}
      {revisingQuote && (
        <form
          onSubmit={handleReviseSubmit}
          className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs"
        >
          <div>
            <p className="font-semibold text-amber-900">
              Revise {revisingQuote.quotationNumber} (Current Rev {revisingQuote.revisionNumber})
            </p>
            <p className="text-amber-700">
              Supersedes prior revision &amp; creates Rev {revisingQuote.revisionNumber + 1}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              <span>New Line Disc %</span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={reviseDiscountPct}
                onChange={(e) => setReviseDiscountPct(e.target.value)}
                className="w-20 rounded border border-amber-300 bg-white px-2 py-1 font-mono"
              />
            </label>
            <input
              placeholder="Revision reason / note"
              value={reviseNote}
              onChange={(e) => setReviseNote(e.target.value)}
              className="w-52 rounded border border-amber-300 bg-white px-2 py-1"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800"
            >
              Confirm Revision
            </button>
            <button
              type="button"
              onClick={() => setRevisingQuote(null)}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-amber-900"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Quotations Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <GitBranch className="h-4 w-4 text-teal-700" />
          <span>Quotations, Revisions &amp; Approvals ({quotations.length})</span>
        </h4>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Quote # / Rev</th>
                <th className="px-3 py-2">Customer &amp; Rep</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2">Valid Until</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {quotations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                    No quotations created yet.
                  </td>
                </tr>
              ) : (
                quotations.map((q) => (
                  <tr key={q.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold text-slate-900">
                        {q.quotationNumber}
                      </div>
                      <div className="text-[11px] text-slate-500">Rev {q.revisionNumber}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900">{q.customer?.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {q.salesperson?.displayName ?? 'Unassigned'}
                        {q.lead ? ` · Lead ${q.lead.code}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${QUOTE_BADGE[q.status]}`}
                      >
                        {q.status}
                      </span>
                      {q.rejectionReason && (
                        <div className="mt-0.5 text-[11px] text-rose-600">{q.rejectionReason}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold">
                      {formatMoney(q.totalAmount, q.currency)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">
                      {q.validUntil.slice(0, 10)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPrintDocument('quotation', q.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50"
                        >
                          <Printer className="h-3 w-3" />
                          <span>Print</span>
                        </button>
                        {q.status === 'DRAFT' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/quotations/${q.id}/submit`,
                                {},
                                'Quotation submitted for approval.',
                              )
                            }
                            className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800"
                          >
                            Submit
                          </button>
                        )}
                        {q.status === 'PENDING_APPROVAL' && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  `/tenants/${tenantId}/sales/quotations/${q.id}/approve`,
                                  {},
                                  'Quotation approved.',
                                )
                              }
                              className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white"
                            >
                              <ClipboardCheck className="h-3 w-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingQuoteId(q.id);
                                setRejectReason('');
                              }}
                              className="rounded border border-rose-300 px-2 py-1 text-[11px] text-rose-700"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {(q.status === 'DRAFT' ||
                          q.status === 'REJECTED' ||
                          q.status === 'APPROVED') && (
                          <button
                            type="button"
                            onClick={() => setRevisingQuote(q)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                          >
                            Revise
                          </button>
                        )}
                        {(q.status === 'APPROVED' || (q.status === 'DRAFT' && !q.requiresApproval)) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/quotations/${q.id}/convert`,
                                {
                                  warehouseId: effectiveWarehouseId || undefined,
                                  confirmImmediately: true,
                                },
                                'Quotation converted to Confirmed Sales Order.',
                              )
                            }
                            className="rounded bg-teal-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
                          >
                            Convert &amp; Confirm SO
                          </button>
                        )}
                      </div>
                      {rejectingQuoteId === q.id && (
                        <div className="mt-2 flex items-center justify-end gap-1">
                          <input
                            placeholder="Rejection reason"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            className="w-40 rounded border border-rose-300 px-2 py-0.5 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!rejectReason.trim()) return;
                              await runAction(
                                `/tenants/${tenantId}/sales/quotations/${q.id}/reject`,
                                { reason: rejectReason.trim() },
                                'Quotation rejected.',
                              );
                              setRejectingQuoteId(null);
                            }}
                            className="rounded bg-rose-700 px-2 py-0.5 text-[11px] text-white"
                          >
                            Send
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          label="Quotations"
          pagination={pagination?.quotations}
          onPageChange={onPageChange ? (p) => onPageChange('quotations', p) : undefined}
        />
      </div>

      {/* Sales Orders Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ShoppingCart className="h-4 w-4 text-indigo-700" />
          <span>Sales Orders, Stock Reservations &amp; Backorder PRs ({orders.length})</span>
        </h4>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Order #</th>
                <th className="px-3 py-2">Customer &amp; Warehouse</th>
                <th className="px-3 py-2">Status &amp; Supply Link</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                    No sales orders yet.
                  </td>
                </tr>
              ) : (
                orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold text-slate-900">{ord.orderNumber}</div>
                      <div className="text-[11px] text-slate-500">{ord.orderDate.slice(0, 10)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900">{ord.customer?.name}</div>
                      <div className="text-[11px] text-slate-500">
                        WH: {ord.warehouse ? `${ord.warehouse.code} · ${ord.warehouse.name}` : 'Service'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ORDER_BADGE[ord.status]}`}
                      >
                        {ord.status}
                      </span>
                      {ord.linkedPurchaseRequest && (
                        <div className="mt-1 font-mono text-[11px] text-amber-700">
                          Backorder PR: {ord.linkedPurchaseRequest.requestNumber} (
                          {ord.linkedPurchaseRequest.status})
                        </div>
                      )}
                      {ord.cancellationReason && (
                        <div className="mt-0.5 text-[11px] text-rose-600">
                          {ord.cancellationReason}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold">
                      {formatMoney(ord.totalAmount, ord.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {ord.status === 'DRAFT' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/orders/${ord.id}/confirm`,
                                { reserveStock: true, createBackorderPr: true },
                                'Sales Order confirmed (stock reserved / backorder PR created).',
                              )
                            }
                            className="inline-flex items-center gap-1 rounded bg-indigo-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-800"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Confirm &amp; Reserve</span>
                          </button>
                        )}
                        {(ord.status === 'CONFIRMED' || ord.status === 'PARTIALLY_DELIVERED') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/invoices`,
                                { salesOrderId: ord.id, autoCalculateCommission: true },
                                'Invoice generated & GL entries posted.',
                              )
                            }
                            className="rounded bg-teal-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
                          >
                            Generate Invoice
                          </button>
                        )}
                        {ord.status !== 'CANCELLED' &&
                          ord.status !== 'DELIVERED' &&
                          ord.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  `/tenants/${tenantId}/sales/orders/${ord.id}/cancel`,
                                  { reason: 'Cancelled from Sales Workspace' },
                                  'Order cancelled & reservations released.',
                                )
                              }
                              className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-[11px] text-rose-700"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>Cancel</span>
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          label="Sales Orders"
          pagination={pagination?.orders}
          onPageChange={onPageChange ? (p) => onPageChange('orders', p) : undefined}
        />
      </div>

      {/* Delivery Scheduling & Dispatch Tracking */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Truck className="h-4 w-4 text-teal-700" />
            <span>Deliveries &amp; Logistics Tracking ({deliveries.length})</span>
          </h4>
        </div>

        <form onSubmit={handleScheduleDelivery} className="grid gap-2 sm:grid-cols-6 text-xs">
          <select
            value={deliveryOrderId}
            onChange={(e) => setDeliveryOrderId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
          >
            <option value="">Select Confirmed Order...</option>
            {orders
              .filter((o) => o.status === 'CONFIRMED' || o.status === 'PARTIALLY_DELIVERED')
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} · {o.customer?.name}
                </option>
              ))}
          </select>
          <select
            value={deliveryWarehouseId || effectiveWarehouseId}
            onChange={(e) => setDeliveryWarehouseId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="">Order Warehouse</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
          <input
            placeholder="Carrier (DHL/FedEx)"
            value={carrierName}
            onChange={(e) => setCarrierName(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5"
          />
          <input
            placeholder="Tracking #"
            value={trackingNumber}
            onChange={(e) => setTrackingNumber(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-700">
              <input
                type="checkbox"
                checked={dispatchImmediately}
                onChange={(e) => setDispatchImmediately(e.target.checked)}
              />
              <span>Dispatch</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-lg bg-slate-900 px-2.5 py-1.5 font-medium text-white hover:bg-slate-800"
            >
              Ship
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Delivery #</th>
                <th className="px-3 py-2">Order &amp; Customer</th>
                <th className="px-3 py-2">Carrier &amp; Tracking</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Workflow Step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {deliveries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                    No deliveries scheduled yet.
                  </td>
                </tr>
              ) : (
                deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{d.deliveryNumber}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{d.salesOrder?.orderNumber}</div>
                      <div className="text-[11px] text-slate-500">{d.customer?.name}</div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {[d.carrierName, d.trackingNumber].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium">
                        {d.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex gap-1">
                        {d.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/deliveries/${d.id}/status`,
                                { status: 'PICKED' },
                                'Delivery marked PICKED.',
                              )
                            }
                            className="rounded border border-slate-300 px-2 py-0.5 text-[11px]"
                          >
                            Mark Picked
                          </button>
                        )}
                        {(d.status === 'PENDING' || d.status === 'PICKED' || d.status === 'PACKED') && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/deliveries/${d.id}/status`,
                                { status: 'DISPATCHED' },
                                'Delivery DISPATCHED & stock issued from inventory.',
                              )
                            }
                            className="rounded bg-indigo-700 px-2 py-0.5 text-[11px] font-medium text-white"
                          >
                            Dispatch (Issue Stock)
                          </button>
                        )}
                        {(d.status === 'DISPATCHED' || d.status === 'IN_TRANSIT') && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                `/tenants/${tenantId}/sales/deliveries/${d.id}/status`,
                                { status: 'DELIVERED' },
                                'Delivery marked DELIVERED.',
                              )
                            }
                            className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-medium text-white"
                          >
                            Mark Delivered
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          label="Deliveries"
          pagination={pagination?.deliveries}
          onPageChange={onPageChange ? (p) => onPageChange('deliveries', p) : undefined}
        />
      </div>
    </div>
  );
}
