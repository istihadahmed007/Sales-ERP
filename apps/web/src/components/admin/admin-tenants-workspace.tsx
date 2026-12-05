'use client';

import { Blocks, Building2, CreditCard, Eye, RefreshCw, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { useAdminAuth } from './admin-auth-context';
import { AdminShell } from './admin-shell';
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminKpiCard,
  AdminLoadingState,
  AdminStatusBadge,
  formatDateTime,
  formatNumber,
} from './admin-ui';
import { PaginationControls } from '../sales/pagination-controls';
import {
  fetchPlatformModules,
  fetchPlatformSubscriptions,
  fetchPlatformTenantDetail,
  fetchPlatformTenants,
  type PaginatedResponse,
  type PlatformModulesData,
  type PlatformSubscriptionsData,
  type PlatformTenantDetail,
  type PlatformTenantRow,
  updateCatalogModule,
  updatePlatformSubscription,
  updatePlatformTenant,
  upsertTenantModuleAsOperator,
} from '@/lib/platform-admin-client';

export function AdminTenantsWorkspace() {
  const { session } = useAdminAuth();
  const searchParams = useSearchParams();
  const activeSection = searchParams?.get('section') || 'tenants';
  const accessToken = session?.accessToken || '';

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [pageState, setPageState] = useState({ section: activeSection, page: 1 });
  const page = pageState.section === activeSection ? pageState.page : 1;
  const setPage = (nextPage: number) => setPageState({ section: activeSection, page: nextPage });

  const [tenantsPage, setTenantsPage] = useState<PaginatedResponse<PlatformTenantRow> | null>(null);
  const [subscriptionsData, setSubscriptionsData] = useState<PlatformSubscriptionsData | null>(null);
  const [modulesData, setModulesData] = useState<PlatformModulesData | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<PlatformTenantDetail | null>(null);

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    try {
      if (activeSection === 'subscriptions') {
        const res = await fetchPlatformSubscriptions(accessToken, {
          page,
          limit: 15,
          search: search || undefined,
          status: statusFilter || undefined,
          plan: planFilter || undefined,
        });
        setErrorMsg(null);
        setSubscriptionsData(res);
      } else if (activeSection === 'modules') {
        const res = await fetchPlatformModules(accessToken, { page, limit: 15 });
        setErrorMsg(null);
        setModulesData(res);
      } else {
        const res = await fetchPlatformTenants(accessToken, {
          page,
          limit: 15,
          search: search || undefined,
          status: statusFilter || undefined,
          plan: planFilter || undefined,
        });
        setErrorMsg(null);
        setTenantsPage(res);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load tenant governance data');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeSection, page, planFilter, search, statusFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function handleInspectTenant(tenantId: string) {
    setBusyId(tenantId);
    setErrorMsg(null);
    try {
      const detail = await fetchPlatformTenantDetail(accessToken, tenantId);
      setSelectedDetail(detail);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load tenant details');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdateTenant(
    tenantId: string,
    body: { status?: string; plan?: string },
    isSubscriptionEndpoint = false,
  ) {
    setBusyId(tenantId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      if (isSubscriptionEndpoint) {
        await updatePlatformSubscription(accessToken, tenantId, body);
      } else {
        await updatePlatformTenant(accessToken, tenantId, body);
      }
      setFeedback('Tenant configuration updated and recorded in the audit log.');
      await loadData();
      if (selectedDetail?.id === tenantId) {
        const refreshed = await fetchPlatformTenantDetail(accessToken, tenantId);
        setSelectedDetail(refreshed);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update tenant');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleCatalogModule(moduleKey: string, nextActive: boolean) {
    setBusyId(moduleKey);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updateCatalogModule(accessToken, moduleKey, { isActive: nextActive });
      setFeedback(`Catalog module ${moduleKey} updated (${nextActive ? 'active' : 'inactive'}).`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update catalog module');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleTenantModule(
    tenantId: string,
    moduleKey: string,
    status: 'ENABLED' | 'DISABLED' | 'TRIAL' | 'SUSPENDED',
  ) {
    setBusyId(`${tenantId}:${moduleKey}`);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await upsertTenantModuleAsOperator(accessToken, tenantId, { moduleKey, status });
      setFeedback(`Module ${moduleKey} set to ${status}.`);
      const detail = await fetchPlatformTenantDetail(accessToken, tenantId);
      setSelectedDetail(detail);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update tenant module');
    } finally {
      setBusyId(null);
    }
  }

  const headerMeta =
    activeSection === 'subscriptions'
      ? {
          title: 'Tenant Subscriptions & Plans',
          subtitle: 'Plan tiers, seat counts, and tenant billing lifecycle controls',
        }
      : activeSection === 'modules'
        ? {
            title: 'Global Business Modules & Entitlements',
            subtitle: 'Catalog governance, module dependencies, and tenant module activation matrix',
          }
        : {
            title: 'Global Tenant Management',
            subtitle: 'Inspect, activate, suspend, and configure multi-tenant organizations',
          };

  return (
    <AdminShell
      title={headerMeta.title}
      subtitle={headerMeta.subtitle}
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      }
    >
      {errorMsg && (
        <div className="mb-4">
          <AdminErrorBanner message={errorMsg} onRetry={() => void loadData()} />
        </div>
      )}
      {feedback && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}

      {activeSection !== 'modules' && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search tenant name or slug..."
            className="min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="TRIAL">TRIAL</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="ARCHIVED">ARCHIVED</option>
          </select>
          <select
            value={planFilter}
            onChange={(e) => {
              setPlanFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Plans</option>
            <option value="STARTER">STARTER</option>
            <option value="GROWTH">GROWTH</option>
            <option value="ENTERPRISE">ENTERPRISE</option>
          </select>
        </div>
      )}

      {loading ? (
        <AdminLoadingState />
      ) : activeSection === 'subscriptions' && subscriptionsData ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            {(['STARTER', 'GROWTH', 'ENTERPRISE'] as const).map((tier) => {
              const bucket = subscriptionsData.summary[tier];
              return (
                <AdminKpiCard
                  key={tier}
                  label={`${tier} Plan Tenants`}
                  value={formatNumber(bucket.total)}
                  subtext={`${bucket.active} active · ${bucket.trial} trial · ${bucket.suspended} suspended`}
                  icon={<CreditCard className="h-4 w-4" />}
                  tone={tier === 'ENTERPRISE' ? 'teal' : 'neutral'}
                />
              );
            })}
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Tenant Subscription Controls</h2>
            {subscriptionsData.tenants.items.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Matching Subscriptions"
                  description="Adjust filters or create an organization to manage its subscription tier."
                />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Organization</th>
                        <th className="px-3 py-2 font-medium">Current Plan</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Seats / Footprint</th>
                        <th className="px-3 py-2 font-medium">Update Tier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {subscriptionsData.tenants.items.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {t.name}
                            <div className="font-mono text-[10px] text-slate-400">{t.slug}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={t.plan} />
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={t.status} />
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {t.membersCount ?? 0} member(s) · {t._count?.companies ?? 0} co ·{' '}
                            {t._count?.tenantModules ?? 0} modules
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              aria-label={`Change plan for ${t.name}`}
                              value={t.plan}
                              disabled={busyId === t.id}
                              onChange={(e) =>
                                void handleUpdateTenant(t.id, { plan: e.target.value }, true)
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="STARTER">STARTER</option>
                              <option value="GROWTH">GROWTH</option>
                              <option value="ENTERPRISE">ENTERPRISE</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Subscriptions"
                  pagination={subscriptionsData.tenants.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      ) : activeSection === 'modules' && modulesData ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <Blocks className="h-4 w-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">Global Module Catalog</h2>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Module</th>
                    <th className="px-3 py-2 font-medium">Category</th>
                    <th className="px-3 py-2 font-medium">Dependencies</th>
                    <th className="px-3 py-2 font-medium">Installs (En / Tr / Dis)</th>
                    <th className="px-3 py-2 font-medium">Global State</th>
                    <th className="px-3 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {modulesData.catalog.map((mod) => (
                    <tr key={mod.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">
                          {mod.name}{' '}
                          {mod.isCore && (
                            <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              CORE
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">{mod.key}</div>
                      </td>
                      <td className="px-3 py-2.5">{mod.category}</td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                        {mod.dependsOnKeys.length > 0 ? mod.dependsOnKeys.join(', ') : 'None'}
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        {mod.installStats.enabled} / {mod.installStats.trial} /{' '}
                        {mod.installStats.disabled}
                      </td>
                      <td className="px-3 py-2.5">
                        <AdminStatusBadge value={mod.isActive ? 'ENABLED' : 'DISABLED'} />
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          disabled={mod.isCore || busyId === mod.key}
                          onClick={() => void handleToggleCatalogModule(mod.key, !mod.isActive)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {mod.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Tenant Module Entitlements</h2>
            {modulesData.tenantModules.items.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Tenant Module Installations Found"
                  description="Tenant module statuses appear here as organizations install or configure ERP capabilities."
                />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Tenant</th>
                        <th className="px-3 py-2 font-medium">Module</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Updated</th>
                        <th className="px-3 py-2 font-medium">Override</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {modulesData.tenantModules.items.map((inst) => (
                        <tr key={inst.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {inst.tenantName}
                            <div className="font-mono text-[10px] text-slate-400">{inst.tenantSlug}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            {inst.module.name}{' '}
                            <span className="font-mono text-[10px] text-slate-400">
                              ({inst.module.key})
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={inst.status} />
                          </td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {formatDateTime(inst.updatedAt)}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              aria-label={`Set module ${inst.module.key} for ${inst.tenantName}`}
                              value={inst.status}
                              disabled={
                                inst.module.isCore ||
                                busyId === `${inst.tenantId}:${inst.module.key}`
                              }
                              onChange={(e) =>
                                void handleToggleTenantModule(
                                  inst.tenantId,
                                  inst.module.key,
                                  e.target.value as 'ENABLED' | 'DISABLED' | 'TRIAL' | 'SUSPENDED',
                                )
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-40"
                            >
                              <option value="ENABLED">ENABLED</option>
                              <option value="TRIAL">TRIAL</option>
                              <option value="DISABLED">DISABLED</option>
                              <option value="SUSPENDED">SUSPENDED</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Tenant Modules"
                  pagination={modulesData.tenantModules.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      ) : tenantsPage ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <section
            className={`rounded-xl border border-slate-200 bg-white p-5 shadow-xs ${
              selectedDetail ? 'lg:col-span-2' : 'lg:col-span-3'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Building2 className="h-4 w-4 text-teal-700" />
                <span>Organizations ({tenantsPage.pagination.total})</span>
              </h2>
            </div>

            {tenantsPage.items.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Tenants Match Current Filters"
                  description="Clear filters or provision a tenant workspace from the ERP platform."
                />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Tenant</th>
                        <th className="px-3 py-2 font-medium">Plan</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Footprint</th>
                        <th className="px-3 py-2 font-medium">Created</th>
                        <th className="px-3 py-2 font-medium">Governance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tenantsPage.items.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {t.name}
                            <div className="font-mono text-[10px] text-slate-400">{t.slug}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={t.plan} />
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={t.status} />
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {t.membersCount ?? 0} users · {t._count?.companies ?? 0} co ·{' '}
                            {t._count?.branches ?? 0} br
                          </td>
                          <td className="px-3 py-2.5 text-slate-500">{formatDateTime(t.createdAt)}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleInspectTenant(t.id)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Eye className="h-3 w-3" />
                                <span>Inspect</span>
                              </button>
                              <select
                                aria-label={`Status for ${t.name}`}
                                value={t.status}
                                disabled={busyId === t.id}
                                onChange={(e) =>
                                  void handleUpdateTenant(t.id, { status: e.target.value })
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                              >
                                <option value="ACTIVE">ACTIVE</option>
                                <option value="TRIAL">TRIAL</option>
                                <option value="SUSPENDED">SUSPENDED</option>
                                <option value="ARCHIVED">ARCHIVED</option>
                              </select>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Tenants"
                  pagination={tenantsPage.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>

          {selectedDetail && (
            <aside className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{selectedDetail.name}</h3>
                  <p className="font-mono text-[11px] text-slate-500">{selectedDetail.slug}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDetail(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close tenant inspector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center">
                  <div>
                    <p className="text-[11px] text-slate-500">Branches</p>
                    <p className="font-semibold text-slate-900">
                      {selectedDetail.stats.branchesCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Members</p>
                    <p className="font-semibold text-slate-900">
                      {selectedDetail.stats.membershipsCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Audit Rows</p>
                    <p className="font-semibold text-slate-900">
                      {selectedDetail.stats.auditCount}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="font-semibold text-slate-800">
                    Companies ({selectedDetail.companies.length})
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {selectedDetail.companies.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-1.5"
                      >
                        <span>
                          {c.displayName}{' '}
                          <span className="font-mono text-[10px] text-slate-400">({c.code})</span>
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {c.baseCurrency}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="font-semibold text-slate-800">
                    Installed Modules ({selectedDetail.tenantModules.length})
                  </p>
                  <ul className="mt-1.5 space-y-1.5">
                    {selectedDetail.tenantModules.map((tm) => (
                      <li
                        key={tm.id}
                        className="flex items-center justify-between gap-2 rounded border border-slate-200 px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{tm.module.name}</p>
                          <p className="font-mono text-[10px] text-slate-400">{tm.module.key}</p>
                        </div>
                        <select
                          value={tm.status}
                          disabled={
                            tm.module.isCore ||
                            busyId === `${selectedDetail.id}:${tm.module.key}`
                          }
                          onChange={(e) =>
                            void handleToggleTenantModule(
                              selectedDetail.id,
                              tm.module.key,
                              e.target.value as 'ENABLED' | 'DISABLED' | 'TRIAL' | 'SUSPENDED',
                            )
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] disabled:opacity-40"
                        >
                          <option value="ENABLED">ENABLED</option>
                          <option value="TRIAL">TRIAL</option>
                          <option value="DISABLED">DISABLED</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </aside>
          )}
        </div>
      ) : null}
    </AdminShell>
  );
}
