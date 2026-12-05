'use client';

import { Ban, KeyRound, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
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
  fetchPlatformAuditLogs,
  fetchPlatformSecuritySummary,
  fetchPlatformTenants,
  type PaginatedResponse,
  type PlatformAuditLogRow,
  type PlatformSecuritySummaryData,
  type PlatformTenantRow,
  revokePlatformSession,
  updatePlatformUserStatus,
} from '@/lib/platform-admin-client';

export function AdminSecurityWorkspace() {
  const { session, operatorProfile } = useAdminAuth();
  const accessToken = session?.accessToken || '';
  const currentSessionId = operatorProfile?.sessionId;

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [summary, setSummary] = useState<PlatformSecuritySummaryData | null>(null);
  const [auditLogs, setAuditLogs] = useState<PaginatedResponse<PlatformAuditLogRow> | null>(null);
  const [tenants, setTenants] = useState<PlatformTenantRow[]>([]);

  const [sessionPage, setSessionPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditOutcome, setAuditOutcome] = useState('');
  const [auditTenantId, setAuditTenantId] = useState('');

  const loadSecurity = useCallback(async () => {
    if (!accessToken) return;
    try {
      const [secData, logsData, tenantsRes] = await Promise.all([
        fetchPlatformSecuritySummary(accessToken, { page: sessionPage, limit: 10 }),
        fetchPlatformAuditLogs(accessToken, {
          page: auditPage,
          limit: 15,
          search: auditSearch || undefined,
          outcome: auditOutcome || undefined,
          tenantId: auditTenantId || undefined,
        }),
        tenants.length === 0
          ? fetchPlatformTenants(accessToken, { page: 1, limit: 100 }).then((r) => r.items)
          : Promise.resolve(tenants),
      ]);
      setErrorMsg(null);
      setSummary(secData);
      setAuditLogs(logsData);
      if (tenants.length === 0) setTenants(tenantsRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load security & audit telemetry');
    } finally {
      setLoading(false);
    }
  }, [accessToken, auditOutcome, auditPage, auditSearch, auditTenantId, sessionPage, tenants]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadSecurity();
    });
    return () => {
      active = false;
    };
  }, [loadSecurity]);

  async function handleRevokeSession(sessionId: string) {
    setBusyId(sessionId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await revokePlatformSession(accessToken, sessionId);
      setFeedback('Session revoked and recorded in audit trail.');
      await loadSecurity();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke session');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnlockUser(userId: string) {
    setBusyId(userId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updatePlatformUserStatus(accessToken, userId, { status: 'ACTIVE' });
      setFeedback('User unlocked / restored to ACTIVE status.');
      await loadSecurity();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to unlock account');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell
      title="Security Governance & Global Audit Logs"
      subtitle="Live active device sessions, lockout/suspension alerts, and immutable cross-tenant audit logs"
      actions={
        <button
          type="button"
          onClick={() => void loadSecurity()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      }
    >
      {errorMsg && (
        <div className="mb-4">
          <AdminErrorBanner message={errorMsg} onRetry={() => void loadSecurity()} />
        </div>
      )}
      {feedback && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}

      {loading && !summary ? (
        <AdminLoadingState />
      ) : (
        <div className="space-y-6">
          {summary && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <AdminKpiCard
                  label="Active User Sessions"
                  value={formatNumber(summary.metrics.activeSessionsCount)}
                  subtext="Non-revoked, unexpired refresh families"
                  icon={<KeyRound className="h-4 w-4" />}
                  tone="teal"
                />
                <AdminKpiCard
                  label="Locked / Failed Accounts"
                  value={formatNumber(summary.metrics.lockedOrFailedCount)}
                  subtext="Suspended, locked, or failed login threshold counters"
                  icon={<Lock className="h-4 w-4" />}
                  tone={summary.metrics.lockedOrFailedCount > 0 ? 'amber' : 'neutral'}
                />
                <AdminKpiCard
                  label="24h Denied / Failed Audit Events"
                  value={formatNumber(summary.metrics.deniedAuditLast24h)}
                  subtext="RBAC denials, failed logins, and unauthorized admin attempts"
                  icon={<ShieldAlert className="h-4 w-4" />}
                  tone={summary.metrics.deniedAuditLast24h > 0 ? 'rose' : 'neutral'}
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h2 className="text-sm font-semibold text-slate-900">Active Sessions</h2>
                  {summary.activeSessions.items.length === 0 ? (
                    <div className="mt-3">
                      <AdminEmptyState
                        title="No Active Sessions"
                        description="Authenticated web and mobile sessions appear here."
                      />
                    </div>
                  ) : (
                    <>
                      <div className="mt-3 overflow-x-auto">
                        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              <th className="px-3 py-2 font-medium">User</th>
                              <th className="px-3 py-2 font-medium">Device / IP</th>
                              <th className="px-3 py-2 font-medium">Last Activity</th>
                              <th className="px-3 py-2 font-medium">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {summary.activeSessions.items.map((sess) => {
                              const isCurrent = sess.id === currentSessionId;
                              return (
                                <tr key={sess.id}>
                                  <td className="px-3 py-2 font-medium text-slate-900">
                                    {sess.user?.email || sess.userId}
                                    {sess.user?.isPlatformOperator && (
                                      <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                        ADMIN
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">
                                    <span className="font-mono text-[11px]">{sess.deviceType}</span>
                                    {sess.ipAddress && ` · ${sess.ipAddress}`}
                                  </td>
                                  <td className="px-3 py-2 text-slate-500">
                                    {formatDateTime(sess.lastActivityAt)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <button
                                      type="button"
                                      disabled={isCurrent || busyId === sess.id}
                                      onClick={() => void handleRevokeSession(sess.id)}
                                      className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      <Ban className="h-3 w-3" />
                                      <span>{isCurrent ? 'Current' : 'Revoke'}</span>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <PaginationControls
                        label="Sessions"
                        pagination={summary.activeSessions.pagination}
                        onPageChange={setSessionPage}
                      />
                    </>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Locked, Suspended & Failed-Login Users
                  </h2>
                  {summary.lockedOrFailedUsers.length === 0 ? (
                    <div className="mt-3">
                      <AdminEmptyState
                        title="No Security Alerts on User Accounts"
                        description="Accounts with failed login attempts, lockouts, or suspensions appear here."
                      />
                    </div>
                  ) : (
                    <div className="mt-3 overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500">
                          <tr>
                            <th className="px-3 py-2 font-medium">Account</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 font-medium">Failures</th>
                            <th className="px-3 py-2 font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {summary.lockedOrFailedUsers.map((u) => (
                            <tr key={u.id}>
                              <td className="px-3 py-2 font-medium text-slate-900">
                                {u.displayName}
                                <div className="font-mono text-[10px] text-slate-500">{u.email}</div>
                              </td>
                              <td className="px-3 py-2">
                                <AdminStatusBadge value={u.status} />
                              </td>
                              <td className="px-3 py-2 font-mono">{u.failedLoginCount}</td>
                              <td className="px-3 py-2">
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => void handleUnlockUser(u.id)}
                                  className="rounded border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
                                >
                                  Unlock / Activate
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {/* Immutable Audit Log Explorer */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Cross-Tenant Audit Log Explorer
                </h2>
                <p className="text-xs text-slate-500">
                  Append-only platform, authentication, RBAC, and tenant governance history
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value);
                    setAuditPage(1);
                  }}
                  placeholder="Filter action, resource, ID..."
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <select
                  value={auditOutcome}
                  onChange={(e) => {
                    setAuditOutcome(e.target.value);
                    setAuditPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Outcomes</option>
                  <option value="SUCCESS">SUCCESS</option>
                  <option value="DENIED">DENIED</option>
                  <option value="FAILURE">FAILURE</option>
                </select>
                <select
                  value={auditTenantId}
                  onChange={(e) => {
                    setAuditTenantId(e.target.value);
                    setAuditPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Scopes (Global + Tenants)</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {auditLogs && auditLogs.items.length === 0 ? (
              <div className="mt-4">
                <AdminEmptyState
                  title="No Audit Events Match Filters"
                  description="Broaden outcome or search filters to view recorded audit events."
                />
              </div>
            ) : auditLogs ? (
              <>
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Timestamp</th>
                        <th className="px-3 py-2 font-medium">Action</th>
                        <th className="px-3 py-2 font-medium">Outcome</th>
                        <th className="px-3 py-2 font-medium">Actor</th>
                        <th className="px-3 py-2 font-medium">Tenant Scope</th>
                        <th className="px-3 py-2 font-medium">Resource</th>
                        <th className="px-3 py-2 font-medium">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.items.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                            {formatDateTime(log.createdAt)}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] font-medium text-slate-900">
                            {log.action}
                          </td>
                          <td className="px-3 py-2">
                            <AdminStatusBadge value={log.outcome} />
                          </td>
                          <td className="px-3 py-2">{log.actor?.email || 'system'}</td>
                          <td className="px-3 py-2">
                            {log.tenant ? (
                              <span>{log.tenant.name}</span>
                            ) : (
                              <span className="font-mono text-[11px] text-slate-400">PLATFORM</span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                            {log.resourceType}
                            {log.resourceId ? `:${log.resourceId.slice(0, 18)}` : ''}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                            {log.ipAddress || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  label="Audit logs"
                  pagination={auditLogs.pagination}
                  onPageChange={setAuditPage}
                />
              </>
            ) : null}
          </section>
        </div>
      )}
    </AdminShell>
  );
}
