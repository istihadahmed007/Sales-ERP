'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  Database,
  History,
  Package,
  Radio,
  Warehouse,
} from 'lucide-react';
import { apiRequest, BranchRecord } from '@/lib/crm-client';
import {
  DomainEventRecord,
  InventoryLotRecord,
  InventorySerialRecord,
  InventorySummaryReport,
  LowStockAlertRecord,
  ProductRecord,
  StockBalanceRecord,
  StockCountRecord,
  StockMovementRecord,
  StockReservationRecord,
  StockTransferRecord,
  WarehouseRecord,
} from '@/lib/operations-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  branches: BranchRecord[];
  products: ProductRecord[];
  warehouses: WarehouseRecord[];
  stockBalances: StockBalanceRecord[];
  lots: InventoryLotRecord[];
  serials: InventorySerialRecord[];
  movements: StockMovementRecord[];
  reservations: StockReservationRecord[];
  transfers: StockTransferRecord[];
  counts: StockCountRecord[];
  alerts: LowStockAlertRecord[];
  summary: InventorySummaryReport | null;
  domainEvents: DomainEventRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

type OpActionMode = 'adjust' | 'reserve' | 'transfer' | 'count' | 'return';

function parseSerialCsv(raw: string): string[] | undefined {
  const list = raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
}

export function InventoryTab({
  accessToken,
  tenantId,
  companyId,
  branches,
  products,
  warehouses,
  stockBalances,
  lots,
  serials,
  movements,
  reservations,
  transfers,
  counts,
  alerts,
  summary,
  domainEvents,
  onRefresh,
  onNotify,
}: Props) {
  const stockedProducts = products.filter((p) => p.trackInventory && p.itemType !== 'SERVICE');

  const [submitting, setSubmitting] = useState(false);
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [actionMode, setActionMode] = useState<OpActionMode>('adjust');

  // Create warehouse
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whType, setWhType] = useState<'MAIN' | 'BRANCH_STORE' | 'TRANSIT' | 'VIRTUAL'>('MAIN');
  const [whBranchId, setWhBranchId] = useState('');
  const [whDefault, setWhDefault] = useState(false);

  // Adjustment
  const [adjWhId, setAdjWhId] = useState('');
  const [adjProdId, setAdjProdId] = useState('');
  const [adjReason, setAdjReason] = useState<
    'OPENING_BALANCE' | 'DAMAGE' | 'SHRINKAGE' | 'FOUND' | 'CORRECTION' | 'EXPIRY_WRITEOFF'
  >('OPENING_BALANCE');
  const [adjDelta, setAdjDelta] = useState('10');
  const [adjCost, setAdjCost] = useState('');
  const [adjLotNo, setAdjLotNo] = useState('');
  const [adjExpiry, setAdjExpiry] = useState('');
  const [adjSerials, setAdjSerials] = useState('');

  // Reservation
  const [resWhId, setResWhId] = useState('');
  const [resProdId, setResProdId] = useState('');
  const [resQty, setResQty] = useState('2');
  const [resRefId, setResRefId] = useState('');

  // Transfer
  const [trFromId, setTrFromId] = useState('');
  const [trToId, setTrToId] = useState('');
  const [trProdId, setTrProdId] = useState('');
  const [trQty, setTrQty] = useState('2');
  const [trSerials, setTrSerials] = useState('');

  // Count
  const [cntWhId, setCntWhId] = useState('');
  const [cntNotes, setCntNotes] = useState('');
  const [countQtyEdits, setCountQtyEdits] = useState<Record<string, string>>({});

  // Customer Return
  const [retWhId, setRetWhId] = useState('');
  const [retProdId, setRetProdId] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retRefId, setRetRefId] = useState('');
  const [retSerials, setRetSerials] = useState('');

  const ensureCompany = () => {
    if (!companyId) {
      onNotify('Select or create a company first', 'err');
      return false;
    }
    return true;
  };

  async function handleCreateWarehouse(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/warehouses`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          code: whCode,
          name: whName,
          warehouseType: whType,
          isDefault: whDefault,
          ...(whBranchId ? { branchId: whBranchId } : {}),
        }),
      });
      setWhCode('');
      setWhName('');
      onNotify('Warehouse created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create warehouse', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePostAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: adjWhId,
          reason: adjReason,
          idempotencyKey: `UI-ADJ-${crypto.randomUUID()}`,
          items: [
            {
              productId: adjProdId,
              quantityDelta: Number(adjDelta),
              ...(adjCost ? { unitCost: Number(adjCost) } : {}),
              ...(adjLotNo.trim() ? { lotNumber: adjLotNo.trim() } : {}),
              ...(adjExpiry ? { expiryDate: new Date(adjExpiry).toISOString() } : {}),
              ...(parseSerialCsv(adjSerials) ? { serialNumbers: parseSerialCsv(adjSerials) } : {}),
            },
          ],
        }),
      });
      setAdjLotNo('');
      setAdjSerials('');
      onNotify('Stock adjustment posted');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post adjustment', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateReservation(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/reservations`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: resWhId,
          productId: resProdId,
          quantity: Number(resQty),
          referenceType: 'SALES_ORDER',
          referenceId: resRefId || `SO-${Date.now().toString().slice(-6)}`,
          idempotencyKey: `UI-RES-${crypto.randomUUID()}`,
        }),
      });
      setResRefId('');
      onNotify('Stock reserved');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reserve stock', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReservationAction(id: string, action: 'release' | 'fulfill') {
    setSubmitting(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/inventory/reservations/${id}/${action}`,
        {
          method: 'POST',
          body: JSON.stringify(
            action === 'fulfill' ? { idempotencyKey: `UI-FULFILL-${crypto.randomUUID()}` } : {},
          ),
        },
      );
      onNotify(`Reservation ${action}d`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed to ${action} reservation`, 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/transfers`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          fromWarehouseId: trFromId,
          toWarehouseId: trToId,
          items: [
            {
              productId: trProdId,
              quantity: Number(trQty),
              ...(parseSerialCsv(trSerials) ? { serialNumbers: parseSerialCsv(trSerials) } : {}),
            },
          ],
        }),
      });
      setTrSerials('');
      onNotify('Transfer draft created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create transfer', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransferAction(id: string, action: 'dispatch' | 'receive') {
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/transfers/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: `UI-XFER-${action}-${crypto.randomUUID()}` }),
      });
      onNotify(`Transfer ${action}ed`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed to ${action} transfer`, 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateCount(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/counts`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: cntWhId,
          ...(cntNotes.trim() ? { notes: cntNotes.trim() } : {}),
        }),
      });
      setCntNotes('');
      onNotify('Physical stock count opened from current ledger snapshot');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to start stock count', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveCountAndPost(count: StockCountRecord) {
    setSubmitting(true);
    try {
      const items = count.items.map((line) => ({
        itemId: line.id,
        countedQuantity: Number(countQtyEdits[line.id] ?? line.countedQuantity),
      }));
      if (items.length > 0) {
        await apiRequest(accessToken, `/tenants/${tenantId}/inventory/counts/${count.id}/lines`, {
          method: 'PUT',
          body: JSON.stringify({ items }),
        });
      }
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/counts/${count.id}/post`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify(`Stock count ${count.countNumber} posted to ledger`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post stock count', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCustomerReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!ensureCompany()) return;
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/returns`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          warehouseId: retWhId,
          referenceId: retRefId || `RET-${Date.now().toString().slice(-6)}`,
          idempotencyKey: `UI-CUSTRET-${crypto.randomUUID()}`,
          items: [
            {
              productId: retProdId,
              quantity: Number(retQty),
              ...(parseSerialCsv(retSerials) ? { serialNumbers: parseSerialCsv(retSerials) } : {}),
            },
          ],
        }),
      });
      setRetRefId('');
      setRetSerials('');
      onNotify('Customer return posted into stock');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post customer return', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAcknowledgeAlert(alertId: string) {
    setSubmitting(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/inventory/alerts/${alertId}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify('Low-stock alert acknowledged');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to acknowledge alert', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  const visibleBalances = filterWarehouseId
    ? stockBalances.filter((b) => b.warehouseId === filterWarehouseId)
    : stockBalances;

  return (
    <div className="space-y-6">
      {/* KPI Valuation & Health Summary */}
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Inventory Valuation</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
              ${summary.totals.totalInventoryValuation.toFixed(2)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">On-Hand Units</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
              {summary.totals.totalUnitsOnHand}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Available / Reserved</p>
            <p className="mt-1 font-mono text-xl font-semibold text-teal-700">
              {summary.totals.totalUnitsAvailable}{' '}
              <span className="text-xs text-slate-500">/ {summary.totals.totalUnitsReserved} res</span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Incoming (PO) / In-Transit</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
              {summary.totals.totalUnitsIncoming}{' '}
              <span className="text-xs text-slate-500">/ {summary.totals.inTransitTransfers} xfer</span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Active Low-Stock Alerts</p>
            <p
              className={`mt-1 font-mono text-xl font-semibold ${
                summary.totals.activeLowStockAlerts > 0 ? 'text-amber-600' : 'text-emerald-700'
              }`}
            >
              {summary.totals.activeLowStockAlerts}
            </p>
          </div>
        </div>
      )}

      {/* Warehouses & Branch Stock */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Warehouse className="h-4 w-4 text-teal-700" />
            <span>Warehouses ({warehouses.length})</span>
          </h3>
          <form onSubmit={handleCreateWarehouse} className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="WH-MAIN"
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <select
                value={whType}
                onChange={(e) =>
                  setWhType(e.target.value as 'MAIN' | 'BRANCH_STORE' | 'TRANSIT' | 'VIRTUAL')
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="MAIN">Central Main</option>
                <option value="BRANCH_STORE">Branch Store</option>
                <option value="TRANSIT">Transit</option>
                <option value="VIRTUAL">Virtual</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Warehouse name"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <select
              value={whBranchId}
              onChange={(e) => setWhBranchId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Central / Company-Wide</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Branch: {b.code} · {b.name}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={whDefault}
                  onChange={(e) => setWhDefault(e.target.checked)}
                />
                <span>Default Warehouse</span>
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Add Warehouse
              </button>
            </div>
          </form>
          <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {warehouses.map((w) => (
              <li key={w.id} className="rounded-lg bg-slate-50 p-2">
                <div className="flex justify-between font-medium text-slate-900">
                  <span>
                    {w.code} · {w.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">{w.warehouseType}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {w.branch ? `Branch: ${w.branch.name}` : 'Company Hub'} ·{' '}
                  {w._count?.stockBalances ?? 0} SKU balances
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Package className="h-4 w-4 text-teal-700" />
              <span>Real-Time Stock Balances ({visibleBalances.length})</span>
            </h3>
            <select
              value={filterWarehouseId}
              onChange={(e) => setFilterWarehouseId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="">All Authorized Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Warehouse / Branch</th>
                  <th className="py-2 pr-3 font-medium">SKU / Item</th>
                  <th className="py-2 pr-3 font-medium">On Hand</th>
                  <th className="py-2 pr-3 font-medium">Reserved</th>
                  <th className="py-2 pr-3 font-medium">Available</th>
                  <th className="py-2 pr-3 font-medium">Incoming</th>
                  <th className="py-2 pr-3 font-medium">Avg Cost</th>
                  <th className="py-2 font-medium">Valuation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleBalances.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-4 text-center text-slate-500">
                      No stock ledger entries yet. Post an adjustment or GRN below.
                    </td>
                  </tr>
                ) : (
                  visibleBalances.map((b) => (
                    <tr key={b.id} className={b.isLowStock ? 'bg-amber-50/60' : undefined}>
                      <td className="py-2 pr-3">
                        <div className="font-medium text-slate-900">{b.warehouse.code}</div>
                        <div className="text-[11px] text-slate-500">
                          {b.warehouse.branch?.name ?? 'Central'}
                        </div>
                      </td>
                      <td className="py-2 pr-3">
                        <div className="font-mono font-semibold text-slate-900">
                          {b.variant?.sku ?? b.product.sku}
                        </div>
                        <div className="text-[11px] text-slate-500">{b.product.name}</div>
                      </td>
                      <td className="py-2 pr-3 font-mono">{Number(b.quantityOnHand)}</td>
                      <td className="py-2 pr-3 font-mono text-amber-700">
                        {Number(b.quantityReserved)}
                      </td>
                      <td className="py-2 pr-3 font-mono font-semibold text-teal-700">
                        {b.quantityAvailable}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-600">
                        {Number(b.quantityIncoming)}
                      </td>
                      <td className="py-2 pr-3 font-mono">${Number(b.averageCost).toFixed(2)}</td>
                      <td className="py-2 font-mono font-semibold text-slate-900">
                        ${b.valuation.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Interactive Inventory Operations Console */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ArrowLeftRight className="h-4 w-4 text-teal-700" />
            <span>Transaction-Safe Stock Operations</span>
          </h3>
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                ['adjust', 'Adjust / Opening'],
                ['reserve', 'Reservations'],
                ['transfer', 'Transfers'],
                ['count', 'Stock Counts'],
                ['return', 'Customer Returns'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActionMode(key)}
                className={`rounded-md px-3 py-1 font-medium ${
                  actionMode === key ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {actionMode === 'adjust' && (
          <form onSubmit={handlePostAdjustment} className="mt-4 grid gap-3 sm:grid-cols-4">
            <select
              value={adjWhId}
              onChange={(e) => setAdjWhId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Target warehouse</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
            <select
              value={adjProdId}
              onChange={(e) => setAdjProdId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Select stocked SKU</option>
              {stockedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>
            <select
              value={adjReason}
              onChange={(e) =>
                setAdjReason(
                  e.target.value as
                    | 'OPENING_BALANCE'
                    | 'DAMAGE'
                    | 'SHRINKAGE'
                    | 'FOUND'
                    | 'CORRECTION'
                    | 'EXPIRY_WRITEOFF',
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="OPENING_BALANCE">Opening Balance</option>
              <option value="FOUND">Found / Addition</option>
              <option value="CORRECTION">Correction</option>
              <option value="DAMAGE">Damage Write-off</option>
              <option value="SHRINKAGE">Shrinkage</option>
              <option value="EXPIRY_WRITEOFF">Expiry Write-off</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.001"
                placeholder="Delta (+/-)"
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                step="0.01"
                placeholder="Unit cost"
                value={adjCost}
                onChange={(e) => setAdjCost(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <input
              type="text"
              placeholder="Lot # (if lot-tracked)"
              value={adjLotNo}
              onChange={(e) => setAdjLotNo(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="date"
              placeholder="Expiry Date"
              value={adjExpiry}
              onChange={(e) => setAdjExpiry(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="Serials comma/space separated"
              value={adjSerials}
              onChange={(e) => setAdjSerials(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              Post Stock Adjustment
            </button>
          </form>
        )}

        {actionMode === 'reserve' && (
          <div className="mt-4 space-y-4">
            <form onSubmit={handleCreateReservation} className="grid gap-3 sm:grid-cols-5">
              <select
                value={resWhId}
                onChange={(e) => setResWhId(e.target.value)}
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
                value={resProdId}
                onChange={(e) => setResProdId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Product</option>
                {stockedProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={resQty}
                onChange={(e) => setResQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="text"
                placeholder="Order Ref (SO-1001)"
                value={resRefId}
                onChange={(e) => setResRefId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
              >
                Reserve Stock
              </button>
            </form>
            <div className="space-y-1.5 text-xs">
              {reservations.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{r.referenceId}</span>{' '}
                    · {r.product?.sku} · Qty <span className="font-mono">{Number(r.quantity)}</span>{' '}
                    @ {r.warehouse?.code}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium">
                      {r.status}
                    </span>
                    {r.status === 'ACTIVE' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleReservationAction(r.id, 'fulfill')}
                          className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] text-white"
                        >
                          Fulfill
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReservationAction(r.id, 'release')}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] text-slate-700"
                        >
                          Release
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {actionMode === 'transfer' && (
          <div className="mt-4 space-y-4">
            <form onSubmit={handleCreateTransfer} className="grid gap-3 sm:grid-cols-6">
              <select
                value={trFromId}
                onChange={(e) => setTrFromId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">From warehouse</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
              <select
                value={trToId}
                onChange={(e) => setTrToId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">To warehouse</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
              <select
                value={trProdId}
                onChange={(e) => setTrProdId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Product</option>
                {stockedProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={trQty}
                onChange={(e) => setTrQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="text"
                placeholder="Serials (optional)"
                value={trSerials}
                onChange={(e) => setTrSerials(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
              >
                Create Transfer
              </button>
            </form>
            <div className="space-y-1.5 text-xs">
              {transfers.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-900">
                      {t.transferNumber}
                    </span>{' '}
                    · {t.fromWarehouse?.code} → {t.toWarehouse?.code} · {t.items.length} line(s)
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium">
                      {t.status}
                    </span>
                    {t.status === 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => handleTransferAction(t.id, 'dispatch')}
                        className="rounded bg-slate-900 px-2.5 py-1 text-[11px] text-white"
                      >
                        Dispatch
                      </button>
                    )}
                    {t.status === 'IN_TRANSIT' && (
                      <button
                        type="button"
                        onClick={() => handleTransferAction(t.id, 'receive')}
                        className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] text-white"
                      >
                        Receive at Destination
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {actionMode === 'count' && (
          <div className="mt-4 space-y-4">
            <form onSubmit={handleCreateCount} className="grid gap-3 sm:grid-cols-3">
              <select
                value={cntWhId}
                onChange={(e) => setCntWhId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              >
                <option value="">Warehouse to count</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Cycle count notes (optional)"
                value={cntNotes}
                onChange={(e) => setCntNotes(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
              >
                Open Stock Count Snapshot
              </button>
            </form>
            <div className="space-y-2 text-xs">
              {counts.map((c) => (
                <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4 text-teal-700" />
                      <span className="font-mono font-semibold text-slate-900">{c.countNumber}</span>
                      <span className="text-slate-600">@ {c.warehouse?.code}</span>
                      <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium">
                        {c.status}
                      </span>
                    </div>
                    {c.status !== 'POSTED' && (
                      <button
                        type="button"
                        onClick={() => handleSaveCountAndPost(c)}
                        className="rounded bg-slate-900 px-3 py-1 text-[11px] font-medium text-white"
                      >
                        Save Count &amp; Post Variances
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {c.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded bg-white px-2.5 py-1.5"
                      >
                        <span>
                          <span className="font-mono font-medium">{item.product?.sku}</span> (Exp:{' '}
                          {Number(item.expectedQuantity)})
                        </span>
                        {c.status === 'POSTED' ? (
                          <span className="font-mono text-slate-700">
                            Counted {Number(item.countedQuantity)} (Var:{' '}
                            {Number(item.varianceQuantity)})
                          </span>
                        ) : (
                          <input
                            type="number"
                            step="0.001"
                            value={countQtyEdits[item.id] ?? String(Number(item.countedQuantity))}
                            onChange={(e) =>
                              setCountQtyEdits((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            className="w-24 rounded border border-slate-300 px-2 py-0.5 font-mono text-xs"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {actionMode === 'return' && (
          <form onSubmit={handleCustomerReturn} className="mt-4 grid gap-3 sm:grid-cols-5">
            <select
              value={retWhId}
              onChange={(e) => setRetWhId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Return Warehouse</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code}
                </option>
              ))}
            </select>
            <select
              value={retProdId}
              onChange={(e) => setRetProdId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              required
            >
              <option value="">Product</option>
              {stockedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0.001"
              step="0.001"
              value={retQty}
              onChange={(e) => setRetQty(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              required
            />
            <input
              type="text"
              placeholder="Invoice / Sales Ref"
              value={retRefId}
              onChange={(e) => setRetRefId(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
            >
              Post Customer Return
            </button>
          </form>
        )}
      </div>

      {/* Low-Stock Alerts, Lots/Serials, Movements History & Domain Events */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span>Low-Stock Alerts ({alerts.length})</span>
          </h3>
          <div className="mt-3 max-h-56 space-y-2 overflow-y-auto text-xs">
            {alerts.length === 0 ? (
              <p className="text-slate-500">All stocked SKUs are above reorder thresholds.</p>
            ) : (
              alerts.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5"
                >
                  <div>
                    <div className="font-mono font-semibold text-slate-900">
                      {a.variant?.sku ?? a.product?.sku} · {a.warehouse?.code}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Available {Number(a.currentAvailable)} / Reorder ≤ {Number(a.reorderLevel)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium">
                      {a.status}
                    </span>
                    {a.status === 'OPEN' && (
                      <button
                        type="button"
                        onClick={() => handleAcknowledgeAlert(a.id)}
                        className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white"
                      >
                        Acknowledge
                      </button>
                    )}
                    {a.status === 'RESOLVED' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Database className="h-4 w-4 text-teal-700" />
            <span>
              Lot &amp; Serial Tracking ({lots.length} lots · {serials.length} serials)
            </span>
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
              <p className="font-medium text-slate-600">Lots (FEFO)</p>
              {lots.map((l) => (
                <div key={l.id} className="rounded bg-slate-50 p-2">
                  <div className="font-mono font-semibold text-slate-900">{l.lotNumber}</div>
                  <div className="text-[11px] text-slate-600">
                    {l.product?.sku} @ {l.warehouse?.code} · OnHand {Number(l.quantityOnHand)}
                  </div>
                  {l.expiryDate && (
                    <div className="text-[11px] text-amber-700">
                      Exp: {new Date(l.expiryDate).toLocaleDateString()}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
              <p className="font-medium text-slate-600">Serials</p>
              {serials.map((s) => (
                <div key={s.id} className="rounded bg-slate-50 p-2">
                  <div className="flex justify-between font-mono font-semibold text-slate-900">
                    <span>{s.serialNumber}</span>
                    <span className="text-[11px] text-teal-700">{s.status}</span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {s.product?.sku} · {s.currentWarehouse?.code ?? 'Unassigned'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Immutable Stock Movement Ledger + Domain Events Feed */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <History className="h-4 w-4 text-teal-700" />
            <span>Movement History ({movements.length})</span>
          </h3>
          <div className="mt-3 max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2 font-medium">Type</th>
                  <th className="py-1.5 pr-2 font-medium">SKU / WH</th>
                  <th className="py-1.5 pr-2 font-medium">Delta</th>
                  <th className="py-1.5 font-medium">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-1.5 pr-2 font-mono text-[11px]">{m.movementType}</td>
                    <td className="py-1.5 pr-2">
                      {m.product?.sku} @ {m.warehouse?.code}
                    </td>
                    <td
                      className={`py-1.5 pr-2 font-mono font-semibold ${
                        Number(m.quantityDelta) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {Number(m.quantityDelta) >= 0 ? '+' : ''}
                      {Number(m.quantityDelta)}
                    </td>
                    <td className="py-1.5 font-mono">{Number(m.afterOnHand)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Radio className="h-4 w-4 text-teal-700" />
            <span>Domain Events Outbox ({domainEvents.length})</span>
          </h3>
          <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto text-xs">
            {domainEvents.map((ev) => (
              <div key={ev.id} className="rounded-lg bg-slate-50 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-teal-800">{ev.eventName}</span>
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium">
                    {ev.status}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                  {ev.aggregateType} · {new Date(ev.occurredAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
