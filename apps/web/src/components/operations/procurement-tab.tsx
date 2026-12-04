'use client';

import { useState } from 'react';
import { ClipboardList, FileCheck, PackageCheck, RotateCcw, Truck } from 'lucide-react';
import { apiRequest } from '@/lib/crm-client';
import {
  GoodsReceiptRecord,
  ProductRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  PurchaseReturnRecord,
  SupplierRecord,
  WarehouseRecord,
} from '@/lib/operations-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  products: ProductRecord[];
  warehouses: WarehouseRecord[];
  suppliers: SupplierRecord[];
  purchaseRequests: PurchaseRequestRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  purchaseReturns: PurchaseReturnRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function ProcurementTab({
  accessToken,
  tenantId,
  companyId,
  products,
  warehouses,
  suppliers,
  purchaseRequests,
  purchaseOrders,
  goodsReceipts,
  purchaseReturns,
  onRefresh,
  onNotify,
}: Props) {
  const [submitting, setSubmitting] = useState(false);

  // Create Supplier
  const [supName, setSupName] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supTerms, setSupTerms] = useState('30');

  // Create Purchase Request
  const [prWhId, setPrWhId] = useState('');
  const [prSupId, setPrSupId] = useState('');
  const [prProdId, setPrProdId] = useState('');
  const [prQty, setPrQty] = useState('10');
  const [prEstCost, setPrEstCost] = useState('100');
  const [prSubmitNow, setPrSubmitNow] = useState(true);

  // Create Direct PO
  const [poWhId, setPoWhId] = useState('');
  const [poSupId, setPoSupId] = useState('');
  const [poProdId, setPoProdId] = useState('');
  const [poQty, setPoQty] = useState('10');
  const [poUnitCost, setPoUnitCost] = useState('100');

  // Partial / Full GRN
  const [grnPoId, setGrnPoId] = useState('');
  const [grnLineId, setGrnLineId] = useState('');
  const [grnQty, setGrnQty] = useState('5');
  const [grnCost, setGrnCost] = useState('');
  const [grnInvNo, setGrnInvNo] = useState('');
  const [grnLotNo, setGrnLotNo] = useState('');

  // Supplier Return
  const [retPoId, setRetPoId] = useState('');
  const [retLineId, setRetLineId] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retReason, setRetReason] = useState('');

  const ensureCompany = () => {
    if (!companyId) {
      onNotify('Select or create a company first', 'err');
      return false;
    }
    return true;
  };

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/suppliers`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          name: supName,
          paymentTermsDays: Number(supTerms),
          ...(supEmail.trim() ? { email: supEmail.trim() } : {}),
        }),
      });
      setSupName('');
      setSupEmail('');
      onNotify('Supplier created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create supplier', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePr(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/purchase-requests`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: prWhId,
          submitImmediately: prSubmitNow,
          ...(prSupId ? { preferredSupplierId: prSupId } : {}),
          items: [
            {
              productId: prProdId,
              requestedQuantity: Number(prQty),
              estimatedUnitCost: Number(prEstCost),
            },
          ],
        }),
      });
      onNotify('Purchase request created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create purchase request', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePrAction(id: string, action: 'submit' | 'approve' | 'reject') {
    setSubmitting(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/procurement/purchase-requests/${id}/${action}`,
        {
          method: 'POST',
          body: JSON.stringify(
            action === 'reject' ? { rejectionReason: 'Rejected via Operations Console' } : {},
          ),
        },
      );
      onNotify(`Purchase request ${action}ed`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed to ${action} request`, 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConvertPrToPo(pr: PurchaseRequestRecord) {
    const supplierId = pr.preferredSupplierId || suppliers[0]?.id;
    if (!supplierId) {
      onNotify('Create or select a preferred supplier before converting PR to PO', 'err');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/purchase-orders`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: pr.warehouseId,
          supplierId,
          purchaseRequestId: pr.id,
        }),
      });
      onNotify(`Converted ${pr.requestNumber} into Purchase Order`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to convert PR to PO', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateDirectPo(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/purchase-orders`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: poWhId,
          supplierId: poSupId,
          items: [
            {
              productId: poProdId,
              quantityOrdered: Number(poQty),
              unitCost: Number(poUnitCost),
            },
          ],
        }),
      });
      onNotify('Purchase order created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create purchase order', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleIssuePo(poId: string) {
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/purchase-orders/${poId}/issue`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify('Purchase order issued & incoming stock updated');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to issue PO', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedGrnPo = purchaseOrders.find((p) => p.id === grnPoId);
  const selectedRetPo = purchaseOrders.find((p) => p.id === retPoId);

  async function handlePostGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany() || !grnPoId || !grnLineId) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/goods-receipts`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          purchaseOrderId: grnPoId,
          idempotencyKey: `UI-GRN-${crypto.randomUUID()}`,
          ...(grnInvNo.trim() ? { supplierInvoiceNo: grnInvNo.trim() } : {}),
          items: [
            {
              purchaseOrderItemId: grnLineId,
              receivedQuantity: Number(grnQty),
              ...(grnCost ? { unitCost: Number(grnCost) } : {}),
              ...(grnLotNo.trim() ? { lotNumber: grnLotNo.trim() } : {}),
            },
          ],
        }),
      });
      setGrnInvNo('');
      setGrnLotNo('');
      onNotify('Goods receipt note posted & stock updated');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post goods receipt', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePostSupplierReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany() || !retPoId || !retLineId) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/procurement/returns`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          purchaseOrderId: retPoId,
          reason: retReason || 'Defective / Returned to Supplier',
          idempotencyKey: `UI-SUPRET-${crypto.randomUUID()}`,
          items: [
            {
              purchaseOrderItemId: retLineId,
              returnedQuantity: Number(retQty),
            },
          ],
        }),
      });
      setRetReason('');
      onNotify('Supplier return posted');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post supplier return', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Suppliers & Purchase Requests */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Truck className="h-4 w-4 text-teal-700" />
            <span>Suppliers ({suppliers.length})</span>
          </h3>
          <form onSubmit={handleCreateSupplier} className="mt-3 space-y-2">
            <input
              type="text"
              placeholder="Supplier company name"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="email"
                placeholder="orders@supplier.com"
                value={supEmail}
                onChange={(e) => setSupEmail(e.target.value)}
                className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                placeholder="Terms (d)"
                value={supTerms}
                onChange={(e) => setSupTerms(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Register Supplier
            </button>
          </form>
          <ul className="mt-3 max-h-44 space-y-1.5 overflow-y-auto text-xs">
            {suppliers.map((s) => (
              <li key={s.id} className="rounded bg-slate-50 p-2">
                <div className="flex justify-between font-medium text-slate-900">
                  <span>{s.name}</span>
                  <span className="font-mono text-slate-500">{s.code}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Terms: {s.paymentTermsDays}d · {s._count?.purchaseOrders ?? 0} POs ·{' '}
                  {s._count?.goodsReceipts ?? 0} GRNs
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ClipboardList className="h-4 w-4 text-teal-700" />
            <span>Purchase Requests &amp; Approval Workflow ({purchaseRequests.length})</span>
          </h3>
          <form onSubmit={handleCreatePr} className="mt-3 grid gap-2.5 sm:grid-cols-6">
            <select
              value={prWhId}
              onChange={(e) => setPrWhId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Warehouse</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code}
                </option>
              ))}
            </select>
            <select
              value={prSupId}
              onChange={(e) => setPrSupId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Preferred Supplier</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={prProdId}
              onChange={(e) => setPrProdId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0.001"
              step="0.001"
              value={prQty}
              onChange={(e) => setPrQty(e.target.value)}
              placeholder="Qty"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <input
              type="number"
              step="0.01"
              value={prEstCost}
              onChange={(e) => setPrEstCost(e.target.value)}
              placeholder="Est Cost"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
            >
              Create PR
            </button>
            <label className="flex items-center gap-1.5 text-xs text-slate-700 sm:col-span-6">
              <input
                type="checkbox"
                checked={prSubmitNow}
                onChange={(e) => setPrSubmitNow(e.target.checked)}
              />
              <span>Submit immediately for manager approval</span>
            </label>
          </form>

          <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto text-xs">
            {purchaseRequests.map((pr) => (
              <div
                key={pr.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
              >
                <div>
                  <span className="font-mono font-semibold text-slate-900">{pr.requestNumber}</span>{' '}
                  · {pr.warehouse?.code} ·{' '}
                  {pr.items.map((i) => `${i.product?.sku} x${Number(i.requestedQuantity)}`).join(', ')}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium">
                    {pr.status}
                  </span>
                  {pr.status === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={() => handlePrAction(pr.id, 'submit')}
                      className="rounded bg-slate-900 px-2 py-1 text-[11px] text-white"
                    >
                      Submit
                    </button>
                  )}
                  {pr.status === 'SUBMITTED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePrAction(pr.id, 'approve')}
                        className="rounded bg-emerald-700 px-2 py-1 text-[11px] text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrAction(pr.id, 'reject')}
                        className="rounded border border-rose-300 bg-white px-2 py-1 text-[11px] text-rose-700"
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {pr.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => handleConvertPrToPo(pr)}
                      className="rounded bg-teal-700 px-2 py-1 text-[11px] text-white"
                    >
                      Convert to PO
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Purchase Orders + Goods Receipt Notes + Supplier Returns */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <FileCheck className="h-4 w-4 text-teal-700" />
          <span>Purchase Orders ({purchaseOrders.length})</span>
        </h3>
        <form onSubmit={handleCreateDirectPo} className="mt-3 grid gap-2.5 sm:grid-cols-6">
          <select
            value={poWhId}
            onChange={(e) => setPoWhId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            required
          >
            <option value="">Receiving Warehouse</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code}
              </option>
            ))}
          </select>
          <select
            value={poSupId}
            onChange={(e) => setPoSupId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            required
          >
            <option value="">Supplier</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={poProdId}
            onChange={(e) => setPoProdId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            required
          >
            <option value="">Product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="0.001"
            step="0.001"
            value={poQty}
            onChange={(e) => setPoQty(e.target.value)}
            placeholder="Ordered Qty"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            required
          />
          <input
            type="number"
            step="0.01"
            value={poUnitCost}
            onChange={(e) => setPoUnitCost(e.target.value)}
            placeholder="Unit Cost"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            required
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            Create Direct PO
          </button>
        </form>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-medium">PO #</th>
                <th className="py-2 pr-3 font-medium">Supplier / WH</th>
                <th className="py-2 pr-3 font-medium">Lines (Ord / Rec / Ret)</th>
                <th className="py-2 pr-3 font-medium">Grand Total</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchaseOrders.map((po) => (
                <tr key={po.id}>
                  <td className="py-2 pr-3 font-mono font-semibold text-slate-900">
                    {po.poNumber}
                  </td>
                  <td className="py-2 pr-3">
                    <div>{po.supplier?.name}</div>
                    <div className="text-[11px] text-slate-500">To {po.warehouse?.code}</div>
                  </td>
                  <td className="py-2 pr-3 font-mono text-[11px]">
                    {po.items.map((item) => (
                      <div key={item.id}>
                        {item.product?.sku}: {Number(item.quantityOrdered)} /{' '}
                        {Number(item.quantityReceived)} / {Number(item.quantityReturned)} @ $
                        {Number(item.unitCost).toFixed(2)}
                      </div>
                    ))}
                  </td>
                  <td className="py-2 pr-3 font-mono font-semibold">
                    ${Number(po.grandTotal).toFixed(2)}
                  </td>
                  <td className="py-2 pr-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium">
                      {po.status}
                    </span>
                  </td>
                  <td className="py-2">
                    {(po.status === 'DRAFT' || po.status === 'APPROVED') && (
                      <button
                        type="button"
                        onClick={() => handleIssuePo(po.id)}
                        className="rounded bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white"
                      >
                        Issue PO
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Partial Receiving (GRN) & Supplier Returns */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <PackageCheck className="h-4 w-4 text-teal-700" />
            <span>Goods Receipt Notes / Partial Receiving ({goodsReceipts.length})</span>
          </h3>
          <form onSubmit={handlePostGrn} className="mt-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={grnPoId}
                onChange={(e) => {
                  setGrnPoId(e.target.value);
                  setGrnLineId('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Select Issued/Partial PO</option>
                {purchaseOrders
                  .filter((p) => p.status === 'ISSUED' || p.status === 'PARTIALLY_RECEIVED')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.poNumber} · {p.supplier?.name}
                    </option>
                  ))}
              </select>
              <select
                value={grnLineId}
                onChange={(e) => setGrnLineId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Select PO Line</option>
                {(selectedGrnPo?.items ?? []).map((item) => {
                  const remaining =
                    Number(item.quantityOrdered) - Number(item.quantityReceived);
                  return (
                    <option key={item.id} value={item.id}>
                      {item.product?.sku} (Rem: {remaining})
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <input
                type="number"
                min="0.001"
                step="0.001"
                placeholder="Recv Qty"
                value={grnQty}
                onChange={(e) => setGrnQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                step="0.01"
                placeholder="Cost Override"
                value={grnCost}
                onChange={(e) => setGrnCost(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Supplier Inv #"
                value={grnInvNo}
                onChange={(e) => setGrnInvNo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Lot # (opt)"
                value={grnLotNo}
                onChange={(e) => setGrnLotNo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
            >
              Post Goods Receipt Note
            </button>
          </form>
          <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {goodsReceipts.map((g) => (
              <li key={g.id} className="rounded bg-slate-50 p-2">
                <div className="flex justify-between font-mono font-semibold text-slate-900">
                  <span>{g.grnNumber}</span>
                  <span>PO {g.purchaseOrder?.poNumber}</span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {g.items.map((i) => `${i.product?.sku} +${Number(i.receivedQuantity)}`).join(', ')}
                  {g.supplierInvoiceNo ? ` · Inv ${g.supplierInvoiceNo}` : ''}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <RotateCcw className="h-4 w-4 text-rose-700" />
            <span>Supplier Returns ({purchaseReturns.length})</span>
          </h3>
          <form onSubmit={handlePostSupplierReturn} className="mt-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={retPoId}
                onChange={(e) => {
                  setRetPoId(e.target.value);
                  setRetLineId('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Select Received PO</option>
                {purchaseOrders
                  .filter((p) => p.status === 'PARTIALLY_RECEIVED' || p.status === 'RECEIVED')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.poNumber} · {p.supplier?.name}
                    </option>
                  ))}
              </select>
              <select
                value={retLineId}
                onChange={(e) => setRetLineId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Select PO Line</option>
                {(selectedRetPo?.items ?? []).map((item) => {
                  const returnable =
                    Number(item.quantityReceived) - Number(item.quantityReturned);
                  return (
                    <option key={item.id} value={item.id}>
                      {item.product?.sku} (Max: {returnable})
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={retQty}
                onChange={(e) => setRetQty(e.target.value)}
                placeholder="Ret Qty"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="text"
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                placeholder="Return reason"
                className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white"
            >
              Post Supplier Return
            </button>
          </form>
          <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {purchaseReturns.map((r) => (
              <li key={r.id} className="rounded bg-slate-50 p-2">
                <div className="flex justify-between font-mono font-semibold text-slate-900">
                  <span>{r.returnNumber}</span>
                  <span>PO {r.purchaseOrder?.poNumber}</span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {r.reason} ·{' '}
                  {r.items.map((i) => `${i.product?.sku} -${Number(i.returnedQuantity)}`).join(', ')}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
