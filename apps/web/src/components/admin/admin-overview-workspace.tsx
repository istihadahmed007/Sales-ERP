'use client';

import {
  Activity,
  Blocks,
  BookOpenCheck,
  Building2,
  Package,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { useAdminAuth } from './admin-auth-context';
import { AdminShell } from './admin-shell';
import {
  AdminDistributionBars,
  AdminEmptyState,
  AdminErrorBanner,
  AdminKpiCard,
  AdminLoadingState,
  AdminRevenueTrendChart,
  AdminStatusBadge,
  formatCurrency,
  formatDateTime,
  formatNumber,
} from './admin-ui';
import { PaginationControls } from '../sales/pagination-controls';
import {
  fetchPlatformAccounting,
  fetchPlatformInventory,
  fetchPlatformOverview,
  fetchPlatformSalesRevenue,
  fetchPlatformTenants,
  type PlatformAccountingData,
  type PlatformInventoryData,
  type PlatformOverviewData,
  type PlatformSalesRevenueData,
  type PlatformTenantRow,
} from '@/lib/platform-admin-client';

export function AdminOverviewWorkspace() {
  const { session } = useAdminAuth();
  const searchParams = useSearchParams();
  const activeSection = searchParams?.get('section') || 'overview';
  const accessToken = session?.accessToken || '';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [overview, setOverview] = useState<PlatformOverviewData | null>(null);
  const [tenantsFilterList, setTenantsFilterList] = useState<PlatformTenantRow[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');
  const [pageState, setPageState] = useState({ section: activeSection, page: 1 });
  const page = pageState.section === activeSection ? pageState.page : 1;
  const setPage = (nextPage: number) => setPageState({ section: activeSection, page: nextPage });

  const [salesData, setSalesData] = useState<PlatformSalesRevenueData | null>(null);
  const [inventoryData, setInventoryData] = useState<PlatformInventoryData | null>(null);
  const [accountingData, setAccountingData] = useState<PlatformAccountingData | null>(null);

  const loadSectionData = useCallback(async () => {
    if (!accessToken) return;
    try {
      if (tenantsFilterList.length === 0) {
        const tPage = await fetchPlatformTenants(accessToken, { page: 1, limit: 100 });
        setTenantsFilterList(tPage.items);
      }

      if (activeSection === 'sales') {
        const data = await fetchPlatformSalesRevenue(accessToken, {
          tenantId: selectedTenantId || undefined,
          page,
          limit: 15,
        });
        setErrorMsg(null);
        setSalesData(data);
      } else if (activeSection === 'inventory') {
        const data = await fetchPlatformInventory(accessToken, {
          tenantId: selectedTenantId || undefined,
          search: inventorySearch || undefined,
          page,
          limit: 15,
        });
        setErrorMsg(null);
        setInventoryData(data);
      } else if (activeSection === 'accounting') {
        const data = await fetchPlatformAccounting(accessToken, {
          tenantId: selectedTenantId || undefined,
          page,
          limit: 15,
        });
        setErrorMsg(null);
        setAccountingData(data);
      } else {
        const data = await fetchPlatformOverview(accessToken);
        setErrorMsg(null);
        setOverview(data);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load platform metrics');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [
    accessToken,
    activeSection,
    inventorySearch,
    page,
    selectedTenantId,
    tenantsFilterList.length,
  ]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadSectionData();
    });
    return () => {
      active = false;
    };
  }, [loadSectionData]);

  const titleBySection: Record<string, { title: string; subtitle: string }> = {
    overview: {
      title: 'Platform Control Plane Overview',
      subtitle: 'Live cross-tenant organizations, commerce, inventory, accounting, and telemetry',
    },
    sales: {
      title: 'Global Sales & Revenue Analytics',
      subtitle: 'Aggregated orders, B2B invoices, payments, retail POS, and travel bookings across tenants',
    },
    inventory: {
      title: 'Global Inventory & Stock Health',
      subtitle: 'Real-time cross-tenant stock balances, valuation, warehouses, and replenishment alerts',
    },
    accounting: {
      title: 'Global Accounting & Ledger Integrity',
      subtitle: 'Posted double-entry balance checks, AR/AP exposure, and journal entries across tenants',
    },
  };
  const headerMeta = titleBySection[activeSection] ?? titleBySection.overview!;

  const tenantFilterBar = activeSection !== 'overview' && (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs font-medium text-slate-600">
          Scope Tenant:
          <select
            value={selectedTenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setPage(1);
            }}
            className="ml-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">All Tenants ({tenantsFilterList.length})</option>
            {tenantsFilterList.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.slug})
              </option>
            ))}
          </select>
        </label>
        {activeSection === 'inventory' && (
          <input
            type="search"
            value={inventorySearch}
            onChange={(e) => {
              setInventorySearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter SKU, product, warehouse..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-800"
          />
        )}
      </div>
      <span className="font-mono text-[11px] text-slate-500">Live PostgreSQL Aggregates</span>
    </div>
  );

  return (
    <AdminShell
      title={headerMeta.title}
      subtitle={headerMeta.subtitle}
      actions={
        <button
          type="button"
          onClick={() => {
            setRefreshing(true);
            void loadSectionData();
          }}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      }
    >
      {errorMsg && (
        <div className="mb-5">
          <AdminErrorBanner message={errorMsg} onRetry={() => void loadSectionData()} />
        </div>
      )}

      {tenantFilterBar}

      {loading ? (
        <AdminLoadingState />
      ) : activeSection === 'sales' && salesData ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminKpiCard
              label="Total Invoiced"
              value={formatCurrency(salesData.summary.invoicesTotal)}
              subtext={`${formatNumber(salesData.summary.invoicesCount)} invoices across ${formatNumber(salesData.summary.ordersCount)} orders`}
              icon={<TrendingUp className="h-4 w-4" />}
              tone="teal"
            />
            <AdminKpiCard
              label="Collected & Paid"
              value={formatCurrency(salesData.summary.paidTotal)}
              subtext={`${formatNumber(salesData.summary.paymentsCount)} payments (${formatCurrency(salesData.summary.paymentsTotal)})`}
            />
            <AdminKpiCard
              label="Overdue Receivables"
              value={formatCurrency(salesData.summary.overdueBalance)}
              subtext={`${formatNumber(salesData.summary.overdueCount)} overdue invoice(s) | Total AR open: ${formatCurrency(salesData.summary.outstandingTotal)}`}
              tone={salesData.summary.overdueCount > 0 ? 'rose' : 'neutral'}
            />
            <AdminKpiCard
              label="Retail POS + Travel"
              value={formatCurrency(salesData.summary.posSalesTotal + salesData.summary.travelRevenue)}
              subtext={`POS: ${formatCurrency(salesData.summary.posSalesTotal)} (${salesData.summary.posSalesCount}) · Travel Margin: ${formatCurrency(salesData.summary.travelMargin)}`}
            />
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Revenue Breakdown by Tenant</h2>
            {salesData.tenantBreakdown.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Tenant Sales Activity Yet"
                  description="Tenant revenue figures will appear once sales orders, invoices, POS sales, or travel bookings are recorded."
                />
              </div>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Tenant</th>
                      <th className="px-3 py-2 font-medium">Orders</th>
                      <th className="px-3 py-2 font-medium">Invoiced</th>
                      <th className="px-3 py-2 font-medium">Paid</th>
                      <th className="px-3 py-2 font-medium">Outstanding</th>
                      <th className="px-3 py-2 font-medium">POS</th>
                      <th className="px-3 py-2 font-medium">Travel</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesData.tenantBreakdown.map((row) => (
                      <tr key={row.tenantId} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-medium text-slate-900">
                          {row.tenantName}{' '}
                          <span className="font-mono text-[11px] text-slate-400">({row.tenantSlug})</span>
                        </td>
                        <td className="px-3 py-2.5">{formatNumber(row.ordersCount)}</td>
                        <td className="px-3 py-2.5 font-mono">{formatCurrency(row.invoicedTotal)}</td>
                        <td className="px-3 py-2.5 font-mono text-emerald-700">{formatCurrency(row.paidTotal)}</td>
                        <td className="px-3 py-2.5 font-mono text-amber-700">
                          {formatCurrency(row.outstandingTotal)}
                        </td>
                        <td className="px-3 py-2.5 font-mono">{formatCurrency(row.posTotal)}</td>
                        <td className="px-3 py-2.5 font-mono">{formatCurrency(row.travelRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Recent Cross-Tenant Invoices</h2>
            {salesData.recentInvoices.items.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Sales Invoices Found"
                  description="Issued and draft invoices across tenants are listed here."
                />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Invoice #</th>
                        <th className="px-3 py-2 font-medium">Tenant</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Issue Date</th>
                        <th className="px-3 py-2 font-medium">Due Date</th>
                        <th className="px-3 py-2 font-medium">Total</th>
                        <th className="px-3 py-2 font-medium">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {salesData.recentInvoices.items.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-mono font-medium text-slate-900">
                            {inv.invoiceNumber}
                          </td>
                          <td className="px-3 py-2.5">{inv.tenantName}</td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={inv.status} />
                          </td>
                          <td className="px-3 py-2.5 text-slate-500">{formatDateTime(inv.issueDate)}</td>
                          <td className="px-3 py-2.5 text-slate-500">{formatDateTime(inv.dueDate)}</td>
                          <td className="px-3 py-2.5 font-mono">
                            {formatCurrency(inv.totalAmount, inv.currency)}
                          </td>
                          <td className="px-3 py-2.5 font-mono">
                            {formatCurrency(inv.balanceAmount, inv.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Invoices"
                  pagination={salesData.recentInvoices.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      ) : activeSection === 'inventory' && inventoryData ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminKpiCard
              label="Total Catalog SKUs"
              value={formatNumber(inventoryData.summary.productsCount)}
              subtext={`${formatNumber(inventoryData.summary.activeProductsCount)} active · ${formatNumber(inventoryData.summary.warehousesCount)} active warehouses`}
              icon={<Package className="h-4 w-4" />}
              tone="teal"
            />
            <AdminKpiCard
              label="Units On Hand"
              value={formatNumber(inventoryData.summary.totalOnHand)}
              subtext={`Reserved: ${formatNumber(inventoryData.summary.totalReserved)} · Incoming: ${formatNumber(inventoryData.summary.totalIncoming)}`}
            />
            <AdminKpiCard
              label="Estimated Valuation"
              value={formatCurrency(inventoryData.summary.estimatedValuation)}
              subtext={`Across ${formatNumber(inventoryData.summary.stockLinesCount)} warehouse balance line(s)`}
            />
            <AdminKpiCard
              label="Open Low-Stock Alerts"
              value={formatNumber(inventoryData.summary.openAlertsCount)}
              subtext="Items currently below reorder threshold"
              tone={inventoryData.summary.openAlertsCount > 0 ? 'amber' : 'neutral'}
            />
          </div>

          {inventoryData.openAlerts.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-amber-950">Open Low-Stock Replenishment Alerts</h2>
              <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-amber-50 text-amber-900">
                    <tr>
                      <th className="px-3 py-2 font-medium">Tenant</th>
                      <th className="px-3 py-2 font-medium">SKU / Product</th>
                      <th className="px-3 py-2 font-medium">Warehouse</th>
                      <th className="px-3 py-2 font-medium">On Hand / Threshold</th>
                      <th className="px-3 py-2 font-medium">Raised</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inventoryData.openAlerts.map((alert) => (
                      <tr key={alert.id}>
                        <td className="px-3 py-2 font-medium">{alert.tenantName}</td>
                        <td className="px-3 py-2">
                          <span className="font-mono text-slate-600">{alert.product?.sku}</span> ·{' '}
                          {alert.product?.name}
                        </td>
                        <td className="px-3 py-2">{alert.warehouse?.name}</td>
                        <td className="px-3 py-2 font-mono text-rose-700">
                          {String(alert.currentQuantity ?? 0)} / {String(alert.thresholdQuantity ?? 0)}
                        </td>
                        <td className="px-3 py-2 text-slate-500">{formatDateTime(alert.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Warehouse Stock Balances</h2>
            {inventoryData.stockBalances.items.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Stock Balances Recorded"
                  description="Inventory quantities and FIFO/weighted valuations appear here as warehouses receive stock."
                />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Tenant</th>
                        <th className="px-3 py-2 font-medium">SKU</th>
                        <th className="px-3 py-2 font-medium">Product</th>
                        <th className="px-3 py-2 font-medium">Warehouse</th>
                        <th className="px-3 py-2 font-medium">On Hand</th>
                        <th className="px-3 py-2 font-medium">Reserved</th>
                        <th className="px-3 py-2 font-medium">Avg Cost</th>
                        <th className="px-3 py-2 font-medium">Valuation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inventoryData.stockBalances.items.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">{row.tenantName}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">{row.productSku}</td>
                          <td className="px-3 py-2.5">{row.productName}</td>
                          <td className="px-3 py-2.5">{row.warehouseName}</td>
                          <td className="px-3 py-2.5 font-mono font-semibold">
                            {formatNumber(row.quantityOnHand)}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">
                            {formatNumber(row.quantityReserved)}
                          </td>
                          <td className="px-3 py-2.5 font-mono">{formatCurrency(row.averageCost)}</td>
                          <td className="px-3 py-2.5 font-mono">{formatCurrency(row.valuation)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Stock lines"
                  pagination={inventoryData.stockBalances.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      ) : activeSection === 'accounting' && accountingData ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminKpiCard
              label="Total Posted Debit"
              value={formatCurrency(accountingData.summary.totalBaseDebit)}
              subtext={`${formatNumber(accountingData.summary.postedCount)} posted journals (${formatNumber(accountingData.summary.draftCount)} draft)`}
              icon={<BookOpenCheck className="h-4 w-4" />}
              tone="teal"
            />
            <AdminKpiCard
              label="Total Posted Credit"
              value={formatCurrency(accountingData.summary.totalBaseCredit)}
              subtext={`Double-entry discrepancy: ${formatCurrency(accountingData.summary.balanceDiscrepancy)}`}
              tone={Math.abs(accountingData.summary.balanceDiscrepancy) > 0.01 ? 'rose' : 'neutral'}
            />
            <AdminKpiCard
              label="Open AR Balance"
              value={formatCurrency(accountingData.summary.arOpenBalance)}
              subtext={`${formatNumber(accountingData.summary.arOpenCount)} open receivable invoice(s)`}
            />
            <AdminKpiCard
              label="Open AP Balance"
              value={formatCurrency(accountingData.summary.apOpenBalance)}
              subtext={`${formatNumber(accountingData.summary.apOpenCount)} open payable bill(s) · Payments: ${formatCurrency(accountingData.summary.paymentsTotal)}`}
            />
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Cross-Tenant Journal Entries</h2>
            {accountingData.journalEntries.items.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Journal Entries Found"
                  description="Double-entry ledger postings across tenants will populate here."
                />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Entry #</th>
                        <th className="px-3 py-2 font-medium">Tenant</th>
                        <th className="px-3 py-2 font-medium">Source</th>
                        <th className="px-3 py-2 font-medium">Description</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Base Debit</th>
                        <th className="px-3 py-2 font-medium">Base Credit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {accountingData.journalEntries.items.map((j) => (
                        <tr key={j.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-mono font-medium text-slate-900">
                            {j.entryNumber}
                          </td>
                          <td className="px-3 py-2.5">{j.tenantName}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">{j.sourceType}</td>
                          <td className="px-3 py-2.5 max-w-xs truncate">{j.description}</td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={j.status} />
                          </td>
                          <td className="px-3 py-2.5 font-mono">
                            {formatCurrency(j.baseTotalDebit, j.currency)}
                          </td>
                          <td className="px-3 py-2.5 font-mono">
                            {formatCurrency(j.baseTotalCredit, j.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Journals"
                  pagination={accountingData.journalEntries.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      ) : overview ? (
        <div className="space-y-6">
          {/* Top KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminKpiCard
              label="Total Tenants"
              value={formatNumber(overview.tenants.total)}
              subtext={`${overview.tenants.active} active · ${overview.tenants.trial} trial · ${overview.tenants.suspended} suspended`}
              icon={<Building2 className="h-4 w-4" />}
              tone="teal"
            />
            <AdminKpiCard
              label="Platform Users & Admins"
              value={formatNumber(overview.users.total)}
              subtext={`${overview.users.platformOperators} super admin(s) · ${overview.users.activeSessions} active session(s)`}
              icon={<Users className="h-4 w-4" />}
            />
            <AdminKpiCard
              label="Gross Commerce Volume"
              value={formatCurrency(
                overview.commerce.salesInvoicesTotal +
                  overview.commerce.posSalesTotal +
                  overview.commerce.travelBookingsRevenue,
              )}
              subtext={`Collected: ${formatCurrency(overview.commerce.salesInvoicesPaid)} · Overdue: ${formatCurrency(overview.commerce.overdueInvoicesBalance)}`}
              icon={<TrendingUp className="h-4 w-4" />}
            />
            <AdminKpiCard
              label="Security & Runtime Health"
              value={overview.monitoring.dbHealthy && overview.monitoring.redisHealthy ? 'Healthy' : 'Degraded'}
              subtext={`p95 ${overview.monitoring.p95LatencyMs}ms · 5xx: ${overview.monitoring.status5xx} · 24h Denied: ${overview.security.deniedAuditLast24h}`}
              icon={<Activity className="h-4 w-4" />}
              tone={overview.monitoring.dbHealthy && overview.monitoring.redisHealthy ? 'teal' : 'rose'}
            />
          </div>

          {/* Secondary Operational Strip */}
          <div className="grid gap-4 sm:grid-cols-3">
            <AdminKpiCard
              label="Inventory Valuation"
              value={formatCurrency(overview.inventory.estimatedStockValuation)}
              subtext={`${formatNumber(overview.inventory.totalUnitsOnHand)} units across ${formatNumber(overview.inventory.warehousesCount)} warehouse(s) · ${overview.inventory.openLowStockAlerts} alert(s)`}
              icon={<Package className="h-4 w-4" />}
            />
            <AdminKpiCard
              label="Ledger Balance (Posted)"
              value={formatCurrency(overview.accounting.totalPostedDebit)}
              subtext={`${formatNumber(overview.accounting.postedJournalsCount)} posted · AR: ${formatCurrency(overview.accounting.arOpenBalance)} · AP: ${formatCurrency(overview.accounting.apOpenBalance)}`}
              icon={<BookOpenCheck className="h-4 w-4" />}
            />
            <AdminKpiCard
              label="Module Entitlements"
              value={`${overview.modules.enabledInstalls} enabled`}
              subtext={`${overview.modules.activeCatalog}/${overview.modules.catalogTotal} catalog active · ${overview.modules.trialInstalls} trial`}
              icon={<Blocks className="h-4 w-4" />}
            />
          </div>

          {/* Charts Row */}
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Daily Cross-Tenant Revenue Trend
                  </h2>
                  <p className="text-xs text-slate-500">
                    Computed from real Sales Invoices, POS Sales, and Travel Bookings
                  </p>
                </div>
                <Link
                  href="/admin?section=sales"
                  className="text-xs font-medium text-teal-700 hover:underline"
                >
                  View Sales Analytics →
                </Link>
              </div>
              <div className="mt-4">
                <AdminRevenueTrendChart series={overview.revenueSeries} />
              </div>
            </section>

            <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Tenant Lifecycle Status</h2>
                <div className="mt-3">
                  <AdminDistributionBars
                    rows={[
                      { label: 'Active', count: overview.tenants.active, colorClass: 'bg-emerald-600' },
                      { label: 'Trial', count: overview.tenants.trial, colorClass: 'bg-amber-500' },
                      { label: 'Suspended', count: overview.tenants.suspended, colorClass: 'bg-rose-600' },
                      { label: 'Archived', count: overview.tenants.archived, colorClass: 'bg-slate-400' },
                    ]}
                  />
                </div>
              </div>
              <div className="border-t border-slate-100 pt-4">
                <h2 className="text-sm font-semibold text-slate-900">Subscription Plans</h2>
                <div className="mt-3">
                  <AdminDistributionBars
                    rows={[
                      {
                        label: 'Enterprise',
                        count: overview.tenants.byPlan.ENTERPRISE,
                        colorClass: 'bg-teal-600',
                      },
                      { label: 'Growth', count: overview.tenants.byPlan.GROWTH, colorClass: 'bg-slate-700' },
                      { label: 'Starter', count: overview.tenants.byPlan.STARTER, colorClass: 'bg-slate-400' },
                    ]}
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Recent Tenants & Recent Audit */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Recent Organizations</h2>
                <Link href="/admin/tenants" className="text-xs font-medium text-teal-700 hover:underline">
                  Manage Tenants →
                </Link>
              </div>
              {overview.recentTenants.length === 0 ? (
                <div className="mt-3">
                  <AdminEmptyState
                    title="No Tenants Provisioned Yet"
                    description="Create or onboard a tenant organization to see it listed here."
                  />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Tenant</th>
                        <th className="px-3 py-2 font-medium">Plan</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Entities</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.recentTenants.map((t) => (
                        <tr key={t.id}>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {t.name}
                            <div className="font-mono text-[10px] text-slate-400">{t.slug}</div>
                          </td>
                          <td className="px-3 py-2">
                            <AdminStatusBadge value={t.plan} />
                          </td>
                          <td className="px-3 py-2">
                            <AdminStatusBadge value={t.status} />
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {t._count?.companies ?? 0} co · {t._count?.branches ?? 0} br ·{' '}
                            {t._count?.tenantModules ?? 0} mod
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <ShieldAlert className="h-4 w-4 text-slate-500" />
                  <span>Latest Global Audit Events</span>
                </h2>
                <Link href="/admin/security" className="text-xs font-medium text-teal-700 hover:underline">
                  Security Explorer →
                </Link>
              </div>
              {overview.recentAuditLogs.length === 0 ? (
                <div className="mt-3">
                  <AdminEmptyState
                    title="No Audit Events Yet"
                    description="Authentication, admin changes, and tenant operations generate immutable audit rows."
                  />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Action</th>
                        <th className="px-3 py-2 font-medium">Actor</th>
                        <th className="px-3 py-2 font-medium">Outcome</th>
                        <th className="px-3 py-2 font-medium">When</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.recentAuditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="px-3 py-2 font-mono text-[11px] font-medium text-slate-800">
                            {log.action}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {log.actor?.email || 'system'}
                          </td>
                          <td className="px-3 py-2">
                            <AdminStatusBadge value={log.outcome} />
                          </td>
                          <td className="px-3 py-2 text-slate-500">{formatDateTime(log.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </AdminShell>
  );
}
