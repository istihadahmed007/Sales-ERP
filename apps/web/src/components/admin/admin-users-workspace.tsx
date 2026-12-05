'use client';

import { RefreshCw, Shield, ShieldOff, UserCheck, UserCog, UserX } from 'lucide-react';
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
  fetchPlatformAdministrators,
  fetchPlatformUsers,
  type PaginatedResponse,
  type PlatformAdministratorsData,
  type PlatformUserRow,
  revokePlatformUserSessions,
  updatePlatformOperatorFlag,
  updatePlatformUserStatus,
} from '@/lib/platform-admin-client';

export function AdminUsersWorkspace() {
  const { session, operatorProfile } = useAdminAuth();
  const searchParams = useSearchParams();
  const activeSection = searchParams?.get('section') || 'users';
  const accessToken = session?.accessToken || '';
  const currentAdminId = operatorProfile?.operator.id;

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [operatorFilter, setOperatorFilter] = useState('');
  const [pageState, setPageState] = useState({ section: activeSection, page: 1 });
  const page = pageState.section === activeSection ? pageState.page : 1;
  const setPage = (nextPage: number) => setPageState({ section: activeSection, page: nextPage });

  const [usersPage, setUsersPage] = useState<PaginatedResponse<PlatformUserRow> | null>(null);
  const [adminsData, setAdminsData] = useState<PlatformAdministratorsData | null>(null);

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    try {
      if (activeSection === 'administrators') {
        const res = await fetchPlatformAdministrators(accessToken);
        setErrorMsg(null);
        setAdminsData(res);
      } else {
        const res = await fetchPlatformUsers(accessToken, {
          page,
          limit: 15,
          search: search || undefined,
          status: statusFilter || undefined,
          isPlatformOperator: operatorFilter || undefined,
        });
        setErrorMsg(null);
        setUsersPage(res);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load user records');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeSection, operatorFilter, page, search, statusFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function handleStatusChange(userId: string, nextStatus: 'ACTIVE' | 'SUSPENDED') {
    setBusyId(userId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updatePlatformUserStatus(accessToken, userId, { status: nextStatus });
      setFeedback(`Account status updated to ${nextStatus} and logged.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleOperator(userId: string, grant: boolean) {
    setBusyId(userId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updatePlatformOperatorFlag(accessToken, userId, { isPlatformOperator: grant });
      setFeedback(
        grant
          ? 'Platform Super Admin access granted (target user sessions reset cleanly).'
          : 'Platform Super Admin access revoked (target user sessions reset cleanly).',
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update administrator role');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeSessions(userId: string) {
    setBusyId(userId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await revokePlatformUserSessions(accessToken, userId);
      setFeedback(`Revoked ${res.revokedCount} active session(s).`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke user sessions');
    } finally {
      setBusyId(null);
    }
  }

  const headerMeta =
    activeSection === 'administrators'
      ? {
          title: 'Platform Super Administrators',
          subtitle: 'Manage privileged operators (`is_platform_operator`) and privilege audit logs',
        }
      : {
          title: 'Global User Directory',
          subtitle: 'Inspect accounts, lock/suspend states, memberships, and active sessions',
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

      {activeSection !== 'administrators' && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search email or display name..."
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
            <option value="">All Account Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="LOCKED">LOCKED</option>
          </select>
          <select
            value={operatorFilter}
            onChange={(e) => {
              setOperatorFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Roles</option>
            <option value="true">Super Admins Only</option>
            <option value="false">Standard Users Only</option>
          </select>
        </div>
      )}

      {loading ? (
        <AdminLoadingState />
      ) : activeSection === 'administrators' && adminsData ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <AdminKpiCard
              label="Active Platform Super Admins"
              value={formatNumber(adminsData.administrators.length)}
              subtext="Governed separately from tenant OWNER & employee roles"
              icon={<UserCog className="h-4 w-4" />}
              tone="teal"
            />
            <AdminKpiCard
              label="Bootstrap & Privilege Events"
              value={formatNumber(adminsData.recentAdminAudit.length)}
              subtext="Recent bootstrap, grant, revoke, and denied admin attempts"
            />
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Authorized Platform Administrators</h2>
            {adminsData.administrators.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Administrators Found"
                  description="Run the trusted bootstrap CLI command (`npm run admin:bootstrap`) to initialize the first administrator."
                />
              </div>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Administrator</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Active Sessions</th>
                      <th className="px-3 py-2 font-medium">Last Sign-In</th>
                      <th className="px-3 py-2 font-medium">Access Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {adminsData.administrators.map((admin) => {
                      const isSelf = admin.id === currentAdminId;
                      return (
                        <tr key={admin.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {admin.displayName}{' '}
                            {isSelf && (
                              <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                YOU
                              </span>
                            )}
                            <div className="font-mono text-[10px] text-slate-500">{admin.email}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={admin.status} />
                          </td>
                          <td className="px-3 py-2.5 font-mono">{admin.activeSessionsCount}</td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {formatDateTime(admin.lastLoginAt)}
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              disabled={isSelf || busyId === admin.id}
                              onClick={() => void handleToggleOperator(admin.id, false)}
                              className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ShieldOff className="h-3 w-3" />
                              <span>Revoke Admin</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Privilege Elevation & Denial Log</h2>
            {adminsData.recentAdminAudit.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="No Privilege Events Recorded"
                  description="Bootstraps, operator promotions, and blocked access attempts appear here."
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
                      <th className="px-3 py-2 font-medium">Target</th>
                      <th className="px-3 py-2 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {adminsData.recentAdminAudit.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-3 py-2 font-mono text-[11px] font-medium text-slate-800">
                          {ev.action}
                        </td>
                        <td className="px-3 py-2">{ev.actor?.email || 'CLI / System'}</td>
                        <td className="px-3 py-2">
                          <AdminStatusBadge value={ev.outcome} />
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                          {ev.resourceId || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-500">{formatDateTime(ev.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : usersPage ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900">
            All User Accounts ({usersPage.pagination.total})
          </h2>
          {usersPage.items.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState
                title="No Users Match Filters"
                description="Try clearing search keywords or account filters."
              />
            </div>
          ) : (
            <>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">User</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Platform Role</th>
                      <th className="px-3 py-2 font-medium">Tenants / Sessions</th>
                      <th className="px-3 py-2 font-medium">Last Sign-In</th>
                      <th className="px-3 py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {usersPage.items.map((u) => {
                      const isSelf = u.id === currentAdminId;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {u.displayName}{' '}
                            {isSelf && (
                              <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                YOU
                              </span>
                            )}
                            <div className="font-mono text-[10px] text-slate-500">{u.email}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <AdminStatusBadge value={u.status} />
                            {u.failedLoginCount > 0 && (
                              <div className="mt-1 text-[10px] text-rose-600">
                                {u.failedLoginCount} failed attempt(s)
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {u.isPlatformOperator ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-medium text-teal-800">
                                <Shield className="h-3 w-3" /> SUPER ADMIN
                              </span>
                            ) : (
                              <span className="font-mono text-[11px] text-slate-500">TENANT USER</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {u.membershipsCount} tenant(s) · {u.activeSessionsCount} session(s)
                          </td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {formatDateTime(u.lastLoginAt)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              {u.status === 'SUSPENDED' || u.status === 'LOCKED' ? (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => void handleStatusChange(u.id, 'ACTIVE')}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
                                >
                                  <UserCheck className="h-3 w-3" />
                                  <span>Activate</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isSelf || busyId === u.id}
                                  onClick={() => void handleStatusChange(u.id, 'SUSPENDED')}
                                  className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <UserX className="h-3 w-3" />
                                  <span>Suspend</span>
                                </button>
                              )}

                              {!u.isPlatformOperator ? (
                                <button
                                  type="button"
                                  disabled={
                                    busyId === u.id || !u.emailVerified || u.status !== 'ACTIVE'
                                  }
                                  onClick={() => void handleToggleOperator(u.id, true)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Shield className="h-3 w-3" />
                                  <span>Grant Admin</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isSelf || busyId === u.id}
                                  onClick={() => void handleToggleOperator(u.id, false)}
                                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <ShieldOff className="h-3 w-3" />
                                  <span>Revoke Admin</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busyId === u.id || u.activeSessionsCount === 0}
                                onClick={() => void handleRevokeSessions(u.id)}
                                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                              >
                                Revoke Sessions
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationControls
                label="Users"
                pagination={usersPage.pagination}
                onPageChange={setPage}
              />
            </>
          )}
        </section>
      ) : null}
    </AdminShell>
  );
}
