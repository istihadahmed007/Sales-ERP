'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  CheckCheck,
  Receipt,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { apiRequest } from '@/lib/crm-client';
import {
  createDefaultSalesPaginationMap,
  fetchSalesWorkspaceSnapshot,
  PrintableSalesDocument,
  SalesPagedCollection,
  SalesWorkspaceSnapshot,
} from '@/lib/sales-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import { classifyResourceError, type ResourceLoadFailure } from '@/lib/resource-loader';
import { SalesPrintPreviewModal } from './sales-print-preview';
import { SalesReportsTab } from './sales-reports-tab';
import { SalesPipelineTab } from './sales-pipeline-tab';
import { SalesBillingTab } from './sales-billing-tab';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type SalesSubTab = 'reports' | 'pipeline' | 'billing';

const EMPTY_SNAPSHOT: SalesWorkspaceSnapshot = {
  companies: [],
  branches: [],
  members: [],
  parties: [],
  leads: [],
  products: [],
  priceLists: [],
  taxRates: [],
  warehouses: [],
  bankAccounts: [],
  purchaseRequests: [],
  tenantModules: [],
  salesEnabled: false,
  moduleCheckKnown: false,
  moduleError: null,
  resourceErrors: [],
  notifications: [],
  unreadNotificationsCount: 0,
  quotations: [],
  orders: [],
  deliveries: [],
  invoices: [],
  payments: [],
  creditNotes: [],
  refunds: [],
  returns: [],
  targets: [],
  commissionRules: [],
  commissions: [],
  pagination: createDefaultSalesPaginationMap(),
  summary: null,
  domainEvents: [],
};

export function SalesWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [pages, setPages] = useState<Partial<Record<SalesPagedCollection, number>>>({});
  const [subTab, setSubTab] = useState<SalesSubTab>('pipeline');
  const [showNotifications, setShowNotifications] = useState(false);
  const [loading, setLoading] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [snapshot, setSnapshot] = useState<SalesWorkspaceSnapshot>(EMPTY_SNAPSHOT);
  const [printDoc, setPrintDoc] = useState<PrintableSalesDocument | null>(null);

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchSalesWorkspaceSnapshot(
        accessToken,
        activeTenantId,
        selectedCompanyId,
        { pages },
      );
      setSnapshot(next);
      if (!selectedCompanyId && next.companies.length > 0) {
        setSelectedCompanyId(next.companies[0]!.id);
      }
    } catch (err) {
      const failure = classifyResourceError('salesWorkspace', 'Sales Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeTenantId, onNotify, pages, selectedCompanyId]);

  const handlePageChange = useCallback((collection: SalesPagedCollection, nextPage: number) => {
    setPages((prev) => ({
      ...prev,
      [collection]: Math.max(1, nextPage),
    }));
  }, []);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    fetchSalesWorkspaceSnapshot(accessToken, activeTenantId, selectedCompanyId, { pages })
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
          const failure = classifyResourceError('salesWorkspace', 'Sales Workspace', err);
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
  }, [accessToken, activeTenantId, onNotify, pages, selectedCompanyId]);

  const effectiveCompany =
    snapshot.companies.find((c) => c.id === selectedCompanyId) ?? snapshot.companies[0];
  const effectiveCompanyId = effectiveCompany?.id ?? '';
  const effectiveCurrency = effectiveCompany?.baseCurrency ?? 'USD';

  async function enableSalesModule() {
    if (!activeTenantId) return;
    setEnabling(true);
    try {
      await apiRequest(accessToken, `/business-modules/tenants/${activeTenantId}`, {
        method: 'PUT',
        body: JSON.stringify({ moduleKey: 'SALES', status: 'ENABLED' }),
      });
      await onTenantRefresh();
      await refreshWorkspace();
      onNotify('Sales Management module enabled.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to enable SALES module', 'err');
    } finally {
      setEnabling(false);
    }
  }

  async function handlePrintDocument(kind: 'quotation' | 'invoice' | 'receipt', id: string) {
    if (!activeTenantId) return;
    const path =
      kind === 'quotation'
        ? `/tenants/${activeTenantId}/sales/quotations/${id}/print`
        : kind === 'invoice'
          ? `/tenants/${activeTenantId}/sales/invoices/${id}/print`
          : `/tenants/${activeTenantId}/sales/payments/${id}/print`;
    try {
      const payload = await apiRequest<PrintableSalesDocument>(accessToken, path);
      setPrintDoc(payload);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load printable document', 'err');
    }
  }

  async function markNotificationRead(id: string) {
    if (!activeTenantId) return;
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/notifications/${id}/read`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await refreshWorkspace();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to mark notification read', 'err');
    }
  }

  async function markAllNotificationsRead() {
    if (!activeTenantId) return;
    const qs = effectiveCompanyId ? `?companyId=${effectiveCompanyId}` : '';
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/notifications/read-all${qs}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await refreshWorkspace();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to mark notifications read', 'err');
    }
  }

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Create or join a tenant first in Platform &amp; Security to open Sales Management.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Context Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-white">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Sales Management, Fulfilment &amp; Revenue Operations
            </h2>
            <p className="text-xs text-slate-500">
              Quotations, Revisions, Orders, Deliveries, Invoicing, Partial Payments, Returns, Targets &amp; Commissions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={activeTenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setSelectedCompanyId('');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                Tenant: {t.name}
              </option>
            ))}
          </select>
          <select
            value={effectiveCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
          >
            {snapshot.companies.map((c) => (
              <option key={c.id} value={c.id}>
                Company: {c.code} · {c.displayName} ({c.baseCurrency})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowNotifications((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium ${
              snapshot.unreadNotificationsCount > 0
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            {snapshot.unreadNotificationsCount > 0 ? (
              <BellRing className="h-3.5 w-3.5" />
            ) : (
              <Bell className="h-3.5 w-3.5" />
            )}
            <span>Alerts ({snapshot.unreadNotificationsCount})</span>
          </button>
        </div>
      </div>

      {/* Notifications Drawer */}
      {showNotifications && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <span className="font-semibold text-slate-900">
              Sales &amp; Operational Notifications ({snapshot.notifications.length})
            </span>
            <button
              type="button"
              onClick={markAllNotificationsRead}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>Mark All Read</span>
            </button>
          </div>
          <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
            {snapshot.notifications.length === 0 ? (
              <p className="text-slate-500">No operational alerts yet.</p>
            ) : (
              snapshot.notifications.map((n) => (
                <div
                  key={n.id}
                  className={`flex items-start justify-between gap-3 rounded-lg border p-2.5 ${
                    n.isRead ? 'border-slate-100 bg-slate-50/50' : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-white">
                        {n.category}
                      </span>
                      <span className="font-semibold text-slate-900">{n.title}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{n.message}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {n.createdAt.slice(0, 19).replace('T', ' ')}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(n.id)}
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:bg-slate-50"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load Sales workspace"
          errors={[loadError]}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {!loadError && snapshot.resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some Sales resources failed to load"
          errors={snapshot.resourceErrors}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {loadError ? null : !snapshot.moduleCheckKnown && snapshot.moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="Sales Management"
          error={snapshot.moduleError}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      ) : !snapshot.moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking Sales Management module status and loading records...
        </div>
      ) : !snapshot.salesEnabled ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-6">
          <h3 className="text-sm font-semibold text-amber-900">
            Sales Management Module Is Not Enabled
          </h3>
          <p className="mt-1 text-xs text-amber-800">
            Enable the SALES business module for this tenant to activate quotations, orders,
            deliveries, auto-GL invoicing, returns, targets, and commissions.
          </p>
          <button
            type="button"
            disabled={enabling}
            onClick={enableSalesModule}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{enabling ? 'Enabling...' : 'Enable SALES Module'}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('pipeline')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'pipeline' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Quotes, Orders &amp; Deliveries</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('billing')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'billing' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>Invoices, Payments &amp; Returns</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('reports')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'reports' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Sales Reports, Targets &amp; Commissions</span>
            </button>
          </div>

          {subTab === 'pipeline' ? (
            <SalesPipelineTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              currency={effectiveCurrency}
              parties={snapshot.parties}
              leads={snapshot.leads}
              members={snapshot.members}
              products={snapshot.products}
              priceLists={snapshot.priceLists}
              taxRates={snapshot.taxRates}
              warehouses={snapshot.warehouses}
              quotations={snapshot.quotations}
              orders={snapshot.orders}
              deliveries={snapshot.deliveries}
              pagination={snapshot.pagination}
              onPageChange={handlePageChange}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
              onPrintDocument={(kind, id) => handlePrintDocument(kind, id)}
            />
          ) : subTab === 'billing' ? (
            <SalesBillingTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              currency={effectiveCurrency}
              parties={snapshot.parties}
              products={snapshot.products}
              warehouses={snapshot.warehouses}
              bankAccounts={snapshot.bankAccounts}
              orders={snapshot.orders}
              invoices={snapshot.invoices}
              payments={snapshot.payments}
              creditNotes={snapshot.creditNotes}
              refunds={snapshot.refunds}
              returns={snapshot.returns}
              pagination={snapshot.pagination}
              onPageChange={handlePageChange}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
              onPrintDocument={(kind, id) => handlePrintDocument(kind, id)}
            />
          ) : (
            <SalesReportsTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              currency={effectiveCurrency}
              branches={snapshot.branches}
              members={snapshot.members}
              bankAccounts={snapshot.bankAccounts}
              orders={snapshot.orders}
              invoices={snapshot.invoices}
              targets={snapshot.targets}
              commissionRules={snapshot.commissionRules}
              commissions={snapshot.commissions}
              summary={snapshot.summary}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}
        </>
      )}

      <SalesPrintPreviewModal document={printDoc} onClose={() => setPrintDoc(null)} />
    </div>
  );
}
