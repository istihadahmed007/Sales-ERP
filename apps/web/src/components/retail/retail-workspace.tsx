'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  Gift,
  PackageCheck,
  RotateCcw,
  ShoppingCart,
  Store,
  Tag,
} from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { apiRequest } from '@/lib/crm-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import { classifyResourceError, type ResourceLoadFailure } from '@/lib/resource-loader';
import {
  fetchRetailWorkspaceSnapshot,
  RetailWorkspaceSnapshot,
  toggleCompanyModuleActivation,
} from '@/lib/extensions-client';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type RetailSubTab = 'pos' | 'online' | 'returns' | 'loyalty';

interface CartLine {
  productId: string;
  variantId?: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

const EMPTY_SNAPSHOT: RetailWorkspaceSnapshot = {
  companies: [],
  branches: [],
  members: [],
  customers: [],
  products: [],
  warehouses: [],
  companyModules: [],
  retailEnabledForCompany: false,
  moduleCheckKnown: false,
  moduleError: null,
  resourceErrors: [],
  terminals: [],
  sessions: [],
  posSales: [],
  onlineOrders: [],
  returns: [],
  promotions: [],
  loyaltyPrograms: [],
  loyaltyAccounts: [],
  report: null,
};

export function RetailWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [subTab, setSubTab] = useState<RetailSubTab>('pos');
  const [loading, setLoading] = useState(false);
  const [togglingModule, setTogglingModule] = useState(false);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [snapshot, setSnapshot] = useState<RetailWorkspaceSnapshot>(EMPTY_SNAPSHOT);

  // POS & Session state
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cartLines, setCartLines] = useState<CartLine[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [posCustomerId, setPosCustomerId] = useState('');
  const [posPromoCode, setPosPromoCode] = useState('');
  const [posRedeemPoints, setPosRedeemPoints] = useState(0);
  const [posPayMethod, setPosPayMethod] = useState<'CASH' | 'CARD' | 'MOBILE_WALLET'>('CASH');
  const [tenderedCash, setTenderedCash] = useState('');
  const [openingFloat, setOpeningFloat] = useState('100');
  const [selectedTerminalId, setSelectedTerminalId] = useState('');
  const [newTerminalCode, setNewTerminalCode] = useState('');
  const [newTerminalName, setNewTerminalName] = useState('');
  const [newTerminalWhId, setNewTerminalWhId] = useState('');
  const [closeCashAmount, setCloseCashAmount] = useState('');

  // Online Order & Fulfillment state
  const [onlineCustomerId, setOnlineCustomerId] = useState('');
  const [onlineWhId, setOnlineWhId] = useState('');
  const [onlineProductId, setOnlineProductId] = useState('');
  const [onlineQty, setOnlineQty] = useState('1');
  const [onlineAddress, setOnlineAddress] = useState('');
  const [onlinePayNow, setOnlinePayNow] = useState(true);
  const [driverByOrder, setDriverByOrder] = useState<Record<string, string>>({});

  // Returns state
  const [returnSourceId, setReturnSourceId] = useState('');
  const [returnReason, setReturnReason] = useState('Customer requested return');
  const [returnRestock, setReturnRestock] = useState(true);

  // Promotions & Loyalty state
  const [promoCode, setPromoCode] = useState('');
  const [promoName, setPromoName] = useState('');
  const [promoType, setPromoType] = useState<'PERCENTAGE' | 'FIXED_AMOUNT'>('PERCENTAGE');
  const [promoVal, setPromoVal] = useState('10');
  const [loyaltyName, setLoyaltyName] = useState('Store VIP Rewards');
  const [pointsPerCurrency, setPointsPerCurrency] = useState('1');
  const [currencyPerPoint, setCurrencyPerPoint] = useState('0.05');

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchRetailWorkspaceSnapshot(
        accessToken,
        activeTenantId,
        selectedCompanyId,
      );
      setSnapshot(next);
      if (!selectedCompanyId && next.companies.length > 0) {
        setSelectedCompanyId(next.companies[0]!.id);
      }
    } catch (err) {
      const failure = classifyResourceError('retailWorkspace', 'Retail Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    fetchRetailWorkspaceSnapshot(accessToken, activeTenantId, selectedCompanyId)
      .then((next) => {
        if (!active) return;
        setLoadError(null);
        setSnapshot(next);
        if (!selectedCompanyId && next.companies.length > 0) {
          setSelectedCompanyId(next.companies[0]!.id);
        }
      })
      .catch((err) => {
        if (active) {
          const failure = classifyResourceError('retailWorkspace', 'Retail Workspace', err);
          setLoadError(failure);
          onNotify(failure.message, 'err');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  const effectiveCompanyId =
    snapshot.companies.find((c) => c.id === selectedCompanyId)?.id ??
    snapshot.companies[0]?.id ??
    '';
  const companyBranches = snapshot.branches.filter((b) => b.companyId === effectiveCompanyId);
  const openSessions = snapshot.sessions.filter((s) => s.status === 'OPEN');

  async function handleToggleRetailModule(enable: boolean) {
    if (!activeTenantId || !effectiveCompanyId) return;
    setTogglingModule(true);
    try {
      await toggleCompanyModuleActivation(
        accessToken,
        activeTenantId,
        effectiveCompanyId,
        'RETAIL_POS',
        enable,
      );
      await onTenantRefresh();
      await refreshWorkspace();
      onNotify(enable ? 'Retail Extension activated for company.' : 'Retail Extension deactivated for company.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update company module', 'err');
    } finally {
      setTogglingModule(false);
    }
  }

  async function handleCreateTerminal(e: React.FormEvent) {
    e.preventDefault();
    const branchId = companyBranches[0]?.id;
    const whId = newTerminalWhId || snapshot.warehouses[0]?.id;
    if (!effectiveCompanyId || !branchId || !whId) {
      onNotify('Create a branch and warehouse in this company before creating a POS terminal.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/terminals`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          branchId,
          warehouseId: whId,
          code: newTerminalCode,
          name: newTerminalName,
        }),
      });
      setNewTerminalCode('');
      setNewTerminalName('');
      await refreshWorkspace();
      onNotify('POS Terminal registered.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create terminal', 'err');
    }
  }

  async function handleOpenSession(e: React.FormEvent) {
    e.preventDefault();
    const termId = selectedTerminalId || snapshot.terminals[0]?.id;
    if (!termId) {
      onNotify('Select or create a POS terminal first.', 'err');
      return;
    }
    try {
      const opened = await apiRequest<{ id: string }>(
        accessToken,
        `/tenants/${activeTenantId}/retail/sessions/open`,
        {
          method: 'POST',
          body: JSON.stringify({ terminalId: termId, openingFloat: Number(openingFloat) || 0 }),
        },
      );
      setSelectedSessionId(opened.id);
      await refreshWorkspace();
      onNotify('Cashier session opened.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to open session', 'err');
    }
  }

  async function handleCloseSession(sessionId: string) {
    const counted = Number(closeCashAmount);
    if (!Number.isFinite(counted) || counted < 0) {
      onNotify('Enter valid closing counted cash amount.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/sessions/${sessionId}/close`, {
        method: 'POST',
        body: JSON.stringify({ closingCountedCash: counted }),
      });
      setCloseCashAmount('');
      await refreshWorkspace();
      onNotify('Cashier session closed & reconciled.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to close session', 'err');
    }
  }

  async function handleBarcodeScan(e: React.FormEvent) {
    e.preventDefault();
    if (!barcodeInput.trim() || !effectiveCompanyId) return;
    try {
      const activeSess =
        openSessions.find((s) => s.id === selectedSessionId) ?? openSessions[0];
      const whParam = activeSess?.terminal?.warehouseId
        ? `&warehouseId=${activeSess.terminal.warehouseId}`
        : '';
      const scanned = await apiRequest<{
        productId: string;
        variantId: string | null;
        sku: string;
        name: string;
        unitPrice: number;
      }>(
        accessToken,
        `/tenants/${activeTenantId}/retail/barcode/scan?companyId=${effectiveCompanyId}&code=${encodeURIComponent(barcodeInput.trim())}${whParam}`,
      );
      setCartLines((prev) => {
        const idx = prev.findIndex(
          (l) => l.productId === scanned.productId && (l.variantId ?? null) === scanned.variantId,
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx]!, quantity: next[idx]!.quantity + 1 };
          return next;
        }
        return [
          ...prev,
          {
            productId: scanned.productId,
            variantId: scanned.variantId ?? undefined,
            sku: scanned.sku,
            name: scanned.name,
            quantity: 1,
            unitPrice: scanned.unitPrice,
          },
        ];
      });
      setBarcodeInput('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Barcode lookup failed', 'err');
    }
  }

  async function handlePosCheckout() {
    const sessId = selectedSessionId || openSessions[0]?.id;
    if (!sessId) {
      onNotify('Open a cashier session before checking out.', 'err');
      return;
    }
    if (cartLines.length === 0) {
      onNotify('Scan or add at least one product to checkout.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/pos-sales/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sessId,
          customerId: posCustomerId || undefined,
          promotionCode: posPromoCode.trim() || undefined,
          redeemLoyaltyPoints: posRedeemPoints || undefined,
          paymentMethod: posPayMethod,
          tenderedAmount: tenderedCash ? Number(tenderedCash) : undefined,
          lines: cartLines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
          })),
        }),
      });
      setCartLines([]);
      setTenderedCash('');
      setPosRedeemPoints(0);
      await refreshWorkspace();
      onNotify('POS Checkout completed with inventory deduction & accounting posting.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'POS Checkout failed', 'err');
    }
  }

  async function handlePlaceOnlineOrder(e: React.FormEvent) {
    e.preventDefault();
    const branchId = companyBranches[0]?.id;
    const whId = onlineWhId || snapshot.warehouses[0]?.id;
    const custId = onlineCustomerId || snapshot.customers[0]?.id;
    const prodId = onlineProductId || snapshot.products[0]?.id;
    if (!effectiveCompanyId || !branchId || !whId || !custId || !prodId) {
      onNotify('Ensure company branch, warehouse, customer, and product exist.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/online-orders`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          branchId,
          warehouseId: whId,
          customerId: custId,
          shippingAddress: onlineAddress,
          payImmediately: onlinePayNow,
          reserveImmediately: true,
          lines: [{ productId: prodId, quantity: Number(onlineQty) || 1 }],
        }),
      });
      setOnlineAddress('');
      await refreshWorkspace();
      onNotify('Online order placed and inventory reserved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to place online order', 'err');
    }
  }

  async function handleFulfillAction(
    orderId: string,
    action: 'PICK' | 'PACK' | 'ASSIGN_DRIVER' | 'DISPATCH' | 'DELIVER' | 'CANCEL',
  ) {
    try {
      const driverUserId = driverByOrder[orderId] || snapshot.members[0]?.userId;
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/online-orders/${orderId}/fulfill`, {
        method: 'POST',
        body: JSON.stringify(
          action === 'ASSIGN_DRIVER' ? { action, driverUserId } : { action },
        ),
      });
      await refreshWorkspace();
      onNotify(`Online order action ${action} succeeded.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed order action ${action}`, 'err');
    }
  }

  async function handleReturnFirstLine(saleId: string) {
    try {
      const sales = await apiRequest<Array<{ id: string; items: Array<{ productId: string }> }>>(
        accessToken,
        `/tenants/${activeTenantId}/retail/pos-sales?companyId=${effectiveCompanyId}`,
      );
      const found = sales.find((s) => s.id === saleId);
      if (!found || !found.items[0]) {
        onNotify('No returnable line item found on selected receipt.', 'err');
        return;
      }
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/returns`, {
        method: 'POST',
        body: JSON.stringify({
          sourceType: 'POS_SALE',
          sourceId: saleId,
          restockItems: returnRestock,
          refundMethod: 'CASH',
          reason: returnReason,
          lines: [{ productId: found.items[0].productId, quantity: 1 }],
        }),
      });
      await refreshWorkspace();
      onNotify('Retail return & refund processed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Return processing failed', 'err');
    }
  }

  async function handleCreatePromotion(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/promotions`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          code: promoCode,
          name: promoName,
          promotionType: promoType,
          discountValue: Number(promoVal),
        }),
      });
      setPromoCode('');
      setPromoName('');
      await refreshWorkspace();
      onNotify('Promotion campaign created.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create promotion', 'err');
    }
  }

  async function handleSaveLoyaltyProgram(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/retail/loyalty/program`, {
        method: 'PUT',
        body: JSON.stringify({
          companyId: effectiveCompanyId,
          name: loyaltyName,
          pointsPerCurrency: Number(pointsPerCurrency),
          currencyPerPoint: Number(currencyPerPoint),
          minRedeemPoints: 10,
          isActive: true,
        }),
      });
      await refreshWorkspace();
      onNotify('Loyalty program updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update loyalty program', 'err');
    }
  }

  const cartEstimate = cartLines.reduce((acc, l) => acc + l.quantity * l.unitPrice, 0);

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Provision a tenant in Tenants &amp; Security first to operate the Retail Extension.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-white">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Retail Extension · POS, Storefront Fulfillment &amp; Loyalty
            </h2>
            <p className="text-xs text-slate-500">
              Company-isolated Retail module sharing platform Inventory, CRM customers, &amp; Double-Entry GL.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeTenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setSelectedCompanyId('');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            value={effectiveCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            {snapshot.companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName} ({c.code})
              </option>
            ))}
          </select>

          {effectiveCompanyId && (
            <button
              type="button"
              disabled={togglingModule}
              onClick={() => handleToggleRetailModule(!snapshot.retailEnabledForCompany)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                snapshot.retailEnabledForCompany
                  ? 'border border-rose-300 text-rose-700 hover:bg-rose-50'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {snapshot.retailEnabledForCompany ? 'Disable Retail for Company' : 'Activate Retail for Company'}
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load Retail & POS workspace"
          errors={[loadError]}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {!loadError && snapshot.resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some Retail Extension resources failed to load"
          errors={snapshot.resourceErrors}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {loadError ? null : !snapshot.moduleCheckKnown && snapshot.moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="Retail & POS Extension"
          error={snapshot.moduleError}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      ) : !snapshot.moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking Retail company activation status and loading POS workspace...
        </div>
      ) : !snapshot.retailEnabledForCompany ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Retail Extension (<code className="font-mono">RETAIL_POS</code>) is not active for this company. Click{' '}
          <strong>Activate Retail for Company</strong> above to enable POS terminals, cashier shifts, online store orders, promotions, and loyalty strictly for this company.
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Net Retail Revenue</p>
              <p className="mt-1 text-xl font-semibold text-slate-900">
                ${(snapshot.report?.netRetailRevenue ?? 0).toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">POS Sales / Open Shifts</p>
              <p className="mt-1 text-xl font-semibold text-slate-900">
                {snapshot.report?.posSalesCount ?? 0} / {snapshot.report?.openSessionsCount ?? 0} open
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Online Orders</p>
              <p className="mt-1 text-xl font-semibold text-slate-900">
                {snapshot.report?.onlineOrdersCount ?? 0} (${(snapshot.report?.onlineRevenue ?? 0).toFixed(2)})
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Outstanding Loyalty Points</p>
              <p className="mt-1 text-xl font-semibold text-teal-700">
                {snapshot.report?.loyaltyOutstandingPoints ?? 0} pts
              </p>
            </div>
          </section>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-xs">
            {[
              { id: 'pos', label: 'POS & Cashier Sessions', icon: ShoppingCart },
              { id: 'online', label: 'Online Orders & Delivery', icon: PackageCheck },
              { id: 'returns', label: 'Returns & Refunds', icon: RotateCcw },
              { id: 'loyalty', label: 'Promotions & Loyalty', icon: Gift },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id as RetailSubTab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                    subTab === t.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {subTab === 'pos' && (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Barcode className="h-4 w-4 text-teal-700" />
                    <span>POS Barcode Scanner &amp; Retail Checkout</span>
                  </h3>
                  <span className="font-mono text-xs text-slate-500">
                    Active Shift: {openSessions[0]?.sessionNumber ?? 'None open'}
                  </span>
                </div>

                <form onSubmit={handleBarcodeScan} className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Scan barcode or type SKU (e.g. RTL-SCAN-01)"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Scan / Add
                  </button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {snapshot.products.slice(0, 6).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setCartLines((prev) => [
                          ...prev,
                          {
                            productId: p.id,
                            sku: p.sku,
                            name: p.name,
                            quantity: 1,
                            unitPrice: Number(p.sellingPrice),
                          },
                        ])
                      }
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                    >
                      + {p.name} (${Number(p.sellingPrice).toFixed(2)})
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 p-3">
                  {cartLines.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">Cart is empty.</p>
                  ) : (
                    cartLines.map((line, i) => (
                      <div key={`${line.productId}-${i}`} className="flex items-center justify-between py-2 text-xs">
                        <div>
                          <span className="font-medium text-slate-900">{line.name}</span>{' '}
                          <span className="font-mono text-slate-500">({line.sku})</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span>Qty: {line.quantity}</span>
                          <span className="font-semibold">${(line.quantity * line.unitPrice).toFixed(2)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <select
                    value={posCustomerId}
                    onChange={(e) => setPosCustomerId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">Walk-in Customer</option>
                    {snapshot.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Promo code"
                    value={posPromoCode}
                    onChange={(e) => setPosPromoCode(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
                  />
                  <input
                    type="number"
                    placeholder="Redeem points"
                    value={posRedeemPoints || ''}
                    onChange={(e) => setPosRedeemPoints(Number(e.target.value) || 0)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <select
                    value={posPayMethod}
                    onChange={(e) => setPosPayMethod(e.target.value as 'CASH' | 'CARD' | 'MOBILE_WALLET')}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="MOBILE_WALLET">Mobile Wallet</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    placeholder={`Tendered (est $${cartEstimate.toFixed(2)})`}
                    value={tenderedCash}
                    onChange={(e) => setTenderedCash(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handlePosCheckout}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    Complete POS Sale (${cartEstimate.toFixed(2)}+)
                  </button>
                </div>

                <div className="pt-2">
                  <h4 className="mb-2 text-xs font-semibold text-slate-700">Recent POS Receipts</h4>
                  <div className="divide-y divide-slate-100 text-xs">
                    {snapshot.posSales.slice(0, 6).map((s) => (
                      <div key={s.id} className="flex items-center justify-between py-2">
                        <div>
                          <span className="font-mono font-semibold text-slate-900">{s.receiptNumber}</span>
                          <span className="ml-2 text-slate-500">{s.customer?.name ?? 'Walk-in'}</span>
                        </div>
                        <span className="font-medium text-emerald-700">
                          ${Number(s.totalAmount).toFixed(2)} · {s.paymentMethod}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Terminals &amp; Cashier Shifts</h3>
                <form onSubmit={handleCreateTerminal} className="space-y-2 border-b border-slate-100 pb-3">
                  <input
                    type="text"
                    placeholder="Terminal code (e.g. POS-01)"
                    value={newTerminalCode}
                    onChange={(e) => setNewTerminalCode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Register name"
                    value={newTerminalName}
                    onChange={(e) => setNewTerminalName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    required
                  />
                  <select
                    value={newTerminalWhId || snapshot.warehouses[0]?.id || ''}
                    onChange={(e) => setNewTerminalWhId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    {snapshot.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-slate-900 py-1.5 text-xs font-medium text-white"
                  >
                    Register Terminal
                  </button>
                </form>

                <form onSubmit={handleOpenSession} className="space-y-2 border-b border-slate-100 pb-3">
                  <select
                    value={selectedTerminalId || snapshot.terminals[0]?.id || ''}
                    onChange={(e) => setSelectedTerminalId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    {snapshot.terminals.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} — {t.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder="Opening Cash Float"
                    value={openingFloat}
                    onChange={(e) => setOpeningFloat(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-teal-700 py-1.5 text-xs font-medium text-white"
                  >
                    Open Cashier Shift
                  </button>
                </form>

                <div className="space-y-2 text-xs">
                  {snapshot.sessions.slice(0, 5).map((s) => (
                    <div key={s.id} className="rounded-lg border border-slate-200 p-2.5">
                      <div className="flex items-center justify-between font-medium">
                        <span className="font-mono">{s.sessionNumber}</span>
                        <span className={s.status === 'OPEN' ? 'text-emerald-700' : 'text-slate-500'}>
                          {s.status}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">
                        Expected Cash: ${Number(s.expectedCash).toFixed(2)} · Sales: ${Number(s.totalSalesAmount).toFixed(2)}
                      </p>
                      {s.status === 'OPEN' && (
                        <div className="mt-2 flex gap-2">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Counted cash"
                            value={closeCashAmount}
                            onChange={(e) => setCloseCashAmount(e.target.value)}
                            className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleCloseSession(s.id)}
                            className="rounded bg-slate-900 px-2.5 py-1 text-xs text-white"
                          >
                            Close Shift
                          </button>
                        </div>
                      )}
                      {s.status === 'CLOSED' && (
                        <p className="mt-1 font-mono text-slate-500">
                          Variance: ${Number(s.cashVariance ?? 0).toFixed(2)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {subTab === 'online' && (
            <div className="grid gap-6 lg:grid-cols-3">
              <form onSubmit={handlePlaceOnlineOrder} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Place Online Store Order</h3>
                <select
                  value={onlineCustomerId || snapshot.customers[0]?.id || ''}
                  onChange={(e) => setOnlineCustomerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {snapshot.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={onlineWhId || snapshot.warehouses[0]?.id || ''}
                  onChange={(e) => setOnlineWhId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {snapshot.warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <select
                  value={onlineProductId || snapshot.products[0]?.id || ''}
                  onChange={(e) => setOnlineProductId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {snapshot.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (${Number(p.sellingPrice).toFixed(2)})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={onlineQty}
                  onChange={(e) => setOnlineQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  placeholder="Quantity"
                />
                <input
                  type="text"
                  required
                  value={onlineAddress}
                  onChange={(e) => setOnlineAddress(e.target.value)}
                  placeholder="Shipping address"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={onlinePayNow}
                    onChange={(e) => setOnlinePayNow(e.target.checked)}
                  />
                  <span>Prepaid online card settlement</span>
                </label>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white"
                >
                  Submit Online Order
                </button>
              </form>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Fulfillment &amp; Delivery Assignment Queue ({snapshot.onlineOrders.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.onlineOrders.map((ord) => (
                    <div key={ord.id} className="space-y-2 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-slate-900">{ord.orderNumber}</span>
                          <span className="ml-2 text-slate-600">{ord.customer?.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono">{ord.status}</span>
                          <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-teal-800">
                            {ord.deliveryStatus}
                          </span>
                          <span className="font-semibold">${Number(ord.totalAmount).toFixed(2)}</span>
                        </div>
                      </div>
                      <p className="text-slate-500">
                        Ship to: {ord.shippingAddress} {ord.trackingCode ? `· Tracking: ${ord.trackingCode}` : ''}
                      </p>
                      {ord.status !== 'DELIVERED' && ord.status !== 'CANCELLED' && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button type="button" onClick={() => handleFulfillAction(ord.id, 'PICK')} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50">Pick</button>
                          <button type="button" onClick={() => handleFulfillAction(ord.id, 'PACK')} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50">Pack</button>
                          <select
                            value={driverByOrder[ord.id] || snapshot.members[0]?.userId || ''}
                            onChange={(e) => setDriverByOrder((p) => ({ ...p, [ord.id]: e.target.value }))}
                            className="rounded border border-slate-300 px-2 py-1"
                          >
                            {snapshot.members.map((m) => (
                              <option key={m.id} value={m.userId}>{m.user.displayName}</option>
                            ))}
                          </select>
                          <button type="button" onClick={() => handleFulfillAction(ord.id, 'ASSIGN_DRIVER')} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50">Assign Driver</button>
                          <button type="button" onClick={() => handleFulfillAction(ord.id, 'DISPATCH')} className="rounded bg-slate-900 px-2 py-1 text-white">Dispatch</button>
                          <button type="button" onClick={() => handleFulfillAction(ord.id, 'DELIVER')} className="rounded bg-teal-700 px-2 py-1 text-white">Mark Delivered</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {subTab === 'returns' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Process POS Return &amp; Refund</h3>
                <select
                  value={returnSourceId || snapshot.posSales[0]?.id || ''}
                  onChange={(e) => setReturnSourceId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {snapshot.posSales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.receiptNumber} — ${Number(s.totalAmount).toFixed(2)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Return reason"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={returnRestock} onChange={(e) => setReturnRestock(e.target.checked)} />
                  <span>Restock returned units back into branch warehouse</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const target = returnSourceId || snapshot.posSales[0]?.id;
                    if (target) void handleReturnFirstLine(target);
                  }}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Refund &amp; Post Credit Note
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  Retail Returns Ledger ({snapshot.returns.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.returns.map((r) => (
                    <div key={r.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <span className="font-mono font-semibold">{r.returnNumber}</span>
                        <p className="text-slate-500">{r.reason} · Restock: {r.restockItems ? 'Yes' : 'No'}</p>
                      </div>
                      <span className="font-semibold text-rose-700">-${Number(r.totalRefundAmount).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {subTab === 'loyalty' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Tag className="h-4 w-4 text-teal-700" />
                  <span>Retail Promotions</span>
                </h3>
                <form onSubmit={handleCreatePromotion} className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    placeholder="Code (e.g. SAVE10)"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs uppercase"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Campaign name"
                    value={promoName}
                    onChange={(e) => setPromoName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <select
                    value={promoType}
                    onChange={(e) => setPromoType(e.target.value as 'PERCENTAGE' | 'FIXED_AMOUNT')}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    <option value="PERCENTAGE">Percentage %</option>
                    <option value="FIXED_AMOUNT">Fixed Amount $</option>
                  </select>
                  <input
                    type="number"
                    required
                    placeholder="Value"
                    value={promoVal}
                    onChange={(e) => setPromoVal(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button type="submit" className="rounded-lg bg-slate-900 py-1.5 text-xs font-medium text-white sm:col-span-2">
                    Create Promotion
                  </button>
                </form>

                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.promotions.map((p) => (
                    <div key={p.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-mono font-semibold">{p.code}</span>
                        <span className="ml-2 text-slate-600">{p.name}</span>
                      </div>
                      <span className="text-teal-700">
                        {p.promotionType === 'PERCENTAGE' ? `${p.discountValue}%` : `$${p.discountValue}`} ({p.usageCount} uses)
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Gift className="h-4 w-4 text-teal-700" />
                  <span>Customer Loyalty Program &amp; Points</span>
                </h3>
                <form onSubmit={handleSaveLoyaltyProgram} className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={loyaltyName}
                    onChange={(e) => setLoyaltyName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs sm:col-span-3"
                    placeholder="Program Name"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={pointsPerCurrency}
                    onChange={(e) => setPointsPerCurrency(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    placeholder="Pts per $"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={currencyPerPoint}
                    onChange={(e) => setCurrencyPerPoint(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    placeholder="$ per Pt"
                  />
                  <button type="submit" className="rounded-lg bg-teal-700 py-1.5 text-xs font-medium text-white">
                    Save Rules
                  </button>
                </form>

                <div className="divide-y divide-slate-100 text-xs">
                  {snapshot.loyaltyAccounts.map((acc) => (
                    <div key={acc.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-medium text-slate-900">{acc.customer?.name}</span>
                        <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 font-mono text-amber-800">
                          {acc.tier}
                        </span>
                      </div>
                      <span className="font-semibold text-teal-700">{acc.pointsBalance} pts</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
