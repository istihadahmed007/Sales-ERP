'use client';

import { useCallback, useEffect, useState } from 'react';
import { Boxes, ClipboardList, Layers, Package, ShoppingCart } from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { apiRequest, BranchRecord, CompanyRecord } from '@/lib/crm-client';
import {
  fetchOperationsWorkspaceSnapshot,
  OperationsWorkspaceSnapshot,
} from '@/lib/operations-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import { classifyResourceError, type ResourceLoadFailure } from '@/lib/resource-loader';
import { CatalogTab } from './catalog-tab';
import { InventoryTab } from './inventory-tab';
import { ProcurementTab } from './procurement-tab';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type OpsSubTab = 'catalog' | 'inventory' | 'procurement';

const EMPTY_SNAPSHOT: OperationsWorkspaceSnapshot = {
  companies: [],
  branches: [],
  tenantModules: [],
  inventoryEnabled: false,
  moduleCheckKnown: false,
  moduleError: null,
  resourceErrors: [],
  categories: [],
  brands: [],
  taxRates: [],
  products: [],
  priceLists: [],
  warehouses: [],
  stockBalances: [],
  lots: [],
  serials: [],
  movements: [],
  reservations: [],
  transfers: [],
  counts: [],
  alerts: [],
  summary: null,
  domainEvents: [],
  suppliers: [],
  purchaseRequests: [],
  purchaseOrders: [],
  goodsReceipts: [],
  purchaseReturns: [],
};

export function OperationsWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [subTab, setSubTab] = useState<OpsSubTab>('inventory');
  const [loading, setLoading] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [snapshot, setSnapshot] = useState<OperationsWorkspaceSnapshot>(EMPTY_SNAPSHOT);

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchOperationsWorkspaceSnapshot(
        accessToken,
        activeTenantId,
        selectedCompanyId,
      );
      setSnapshot(next);
      if (!selectedCompanyId && next.companies.length > 0) {
        setSelectedCompanyId(next.companies[0]!.id);
      }
    } catch (err) {
      const failure = classifyResourceError('operationsWorkspace', 'Operations Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    fetchOperationsWorkspaceSnapshot(accessToken, activeTenantId, selectedCompanyId)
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
          const failure = classifyResourceError('operationsWorkspace', 'Operations Workspace', err);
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

  async function handleEnableInventoryModule() {
    if (!activeTenantId) return;
    setEnabling(true);
    try {
      await apiRequest(accessToken, `/business-modules/tenants/${activeTenantId}`, {
        method: 'PUT',
        body: JSON.stringify({ moduleKey: 'INVENTORY', status: 'ENABLED' }),
      });
      onNotify('Products, Inventory & Procurement module enabled');
      await onTenantRefresh();
      await refreshWorkspace();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to enable INVENTORY module', 'err');
    } finally {
      setEnabling(false);
    }
  }

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
        Create a tenant in &ldquo;Tenants &amp; Security&rdquo; first to manage catalog, stock,
        and procurement.
      </div>
    );
  }

  const effectiveCompanyId = selectedCompanyId || snapshot.companies[0]?.id || '';

  return (
    <div className="space-y-6">
      {/* Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Tenant Scope
            </label>
            <select
              value={activeTenantId}
              onChange={(e) => {
                setSelectedTenantId(e.target.value);
                setSelectedCompanyId('');
              }}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.slug})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Company Context
            </label>
            <select
              value={effectiveCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
            >
              {snapshot.companies.map((c: CompanyRecord) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.displayName}
                </option>
              ))}
            </select>
          </div>
          {snapshot.branches.length > 0 && (
            <div className="hidden text-xs text-slate-500 sm:block">
              {snapshot.branches.length} branch(es) ·{' '}
              {(snapshot.branches as BranchRecord[]).map((b) => b.code).join(', ')}
            </div>
          )}
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
          {(
            [
              ['inventory', 'Inventory & Ledger', Boxes],
              ['catalog', 'Catalog & Pricing', Layers],
              ['procurement', 'Procurement & GRN', ShoppingCart],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                subTab === id
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load Operations workspace"
          errors={[loadError]}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {!loadError && snapshot.resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some Inventory or Procurement resources failed to load"
          errors={snapshot.resourceErrors}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {loadError ? null : !snapshot.moduleCheckKnown && snapshot.moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="Inventory & Procurement"
          error={snapshot.moduleError}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      ) : !snapshot.moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking Inventory &amp; Procurement module status and loading records...
        </div>
      ) : !snapshot.inventoryEnabled ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center">
          <Package className="mx-auto h-10 w-10 text-amber-600" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            Inventory &amp; Procurement Module Is Disabled
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-xs text-slate-600">
            Activate the INVENTORY business extension for this tenant to manage SKUs, multi-branch
            warehouses, transaction-safe stock balances, lots/serials, purchase orders, and GRNs.
          </p>
          <button
            type="button"
            disabled={enabling}
            onClick={handleEnableInventoryModule}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <ClipboardList className="h-4 w-4" />
            <span>{enabling ? 'Enabling...' : 'Enable Inventory & Procurement Module'}</span>
          </button>
        </div>
      ) : (
        <div className={loading ? 'opacity-80 transition-opacity' : ''}>
          {subTab === 'catalog' && (
            <CatalogTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              categories={snapshot.categories}
              brands={snapshot.brands}
              taxRates={snapshot.taxRates}
              products={snapshot.products}
              priceLists={snapshot.priceLists}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}
          {subTab === 'inventory' && (
            <InventoryTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              branches={snapshot.branches}
              products={snapshot.products}
              warehouses={snapshot.warehouses}
              stockBalances={snapshot.stockBalances}
              lots={snapshot.lots}
              serials={snapshot.serials}
              movements={snapshot.movements}
              reservations={snapshot.reservations}
              transfers={snapshot.transfers}
              counts={snapshot.counts}
              alerts={snapshot.alerts}
              summary={snapshot.summary}
              domainEvents={snapshot.domainEvents}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}
          {subTab === 'procurement' && (
            <ProcurementTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              products={snapshot.products}
              warehouses={snapshot.warehouses}
              suppliers={snapshot.suppliers}
              purchaseRequests={snapshot.purchaseRequests}
              purchaseOrders={snapshot.purchaseOrders}
              goodsReceipts={snapshot.goodsReceipts}
              purchaseReturns={snapshot.purchaseReturns}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}
        </div>
      )}
    </div>
  );
}
