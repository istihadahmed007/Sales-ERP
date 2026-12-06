'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Boxes,
  Briefcase,
  Building2,
  CheckCircle2,
  Database,
  Landmark,
  Layers,
  Loader2,
  LogOut,
  Plane,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ApiHealthReport,
  AuthSessionResponse,
  BusinessModuleRecord,
  DeviceSessionRecord,
  fetchPublicPlatformStatus,
  getPublicApiRootUrl,
  SystemInfoPayload,
  TenantRecord,
} from '@/lib/api-client';
import { apiRequest } from '@/lib/crm-client';
import {
  configureSessionBridge,
  type ActiveWebSession,
  WebSessionManager,
} from '@/lib/web-session';
import { AccountingWorkspace } from '@/components/accounting/accounting-workspace';
import { AiWorkspace } from '@/components/ai/ai-workspace';
import { DemoModeBanner } from '@/components/auth/demo-mode-banner';
import { CrmWorkspace } from '@/components/crm/crm-workspace';
import { OperationsWorkspace } from '@/components/operations/operations-workspace';
import { RetailWorkspace } from '@/components/retail/retail-workspace';
import { SalesWorkspace } from '@/components/sales/sales-workspace';
import { TravelWorkspace } from '@/components/travel/travel-workspace';
import { WorkflowsWorkspace } from '@/components/workflows/workflows-workspace';
import { CreateTenantSchema } from '@salesflow/contracts';
import { normalizeSlug } from '@salesflow/shared';

interface Props {
  initialHealth: ApiHealthReport;
  initialSystemInfo: SystemInfoPayload | null;
  initialReachable: boolean;
}

function UserAvatar({
  displayName,
  avatarUrl,
}: {
  displayName: string;
  avatarUrl: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'U';

  if (avatarUrl && !imgFailed) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={avatarUrl}
        alt={displayName}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-9 w-9 rounded-full border border-slate-200 object-cover"
      />
    );
  }

  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
      {initials}
    </span>
  );
}

export function FoundationDashboard({
  initialHealth,
  initialSystemInfo,
  initialReachable,
}: Props) {
  const router = useRouter();
  const [health, setHealth] = useState<ApiHealthReport>(initialHealth);
  const [systemInfo, setSystemInfo] = useState<SystemInfoPayload | null>(initialSystemInfo);
  const [apiReachable, setApiReachable] = useState<boolean>(initialReachable);
  const [refreshing, setRefreshing] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const sessionManagerRef = useRef<WebSessionManager | null>(null);

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [tenants, setTenants] = useState<TenantRecord[]>([]);
  const [modules, setModules] = useState<BusinessModuleRecord[]>([]);
  const [devices, setDevices] = useState<DeviceSessionRecord[]>([]);

  const [tenantName, setTenantName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [workspaceView, setWorkspaceView] = useState<
    'ai' | 'workflows' | 'retail' | 'travel' | 'sales' | 'accounting' | 'operations' | 'crm' | 'platform'
  >('ai');
  const [submitting, setSubmitting] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [demoResetEpoch, setDemoResetEpoch] = useState(0);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleNotify = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setFeedback({ kind, text });
  }, []);

  const apiRoot = getPublicApiRootUrl();

  const loadAuthenticatedWorkspace = useCallback(async (accessToken: string) => {
    setWorkspaceLoadError(null);
    const [tenantsResult, modulesResult, sessionsResult] = await Promise.allSettled([
      apiRequest<TenantRecord[]>(accessToken, '/tenants?limit=10'),
      apiRequest<BusinessModuleRecord[]>(accessToken, '/business-modules'),
      apiRequest<DeviceSessionRecord[]>(accessToken, '/me/sessions'),
    ]);

    const errors: string[] = [];
    if (tenantsResult.status === 'fulfilled') {
      setTenants(tenantsResult.value);
    } else {
      setTenants([]);
      errors.push(
        tenantsResult.reason instanceof Error
          ? `Tenants: ${tenantsResult.reason.message}`
          : 'Tenants failed to load',
      );
    }
    if (modulesResult.status === 'fulfilled') {
      setModules(modulesResult.value);
    } else {
      setModules([]);
      errors.push(
        modulesResult.reason instanceof Error
          ? `Modules: ${modulesResult.reason.message}`
          : 'Modules failed to load',
      );
    }
    if (sessionsResult.status === 'fulfilled') {
      setDevices(sessionsResult.value);
    } else {
      setDevices([]);
      errors.push(
        sessionsResult.reason instanceof Error
          ? `Sessions: ${sessionsResult.reason.message}`
          : 'Sessions failed to load',
      );
    }
    if (errors.length > 0) {
      setWorkspaceLoadError(errors.join(' | '));
    }
  }, []);

  const redirectToLogin = useCallback(
    (reason?: string) => {
      const currentParams =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const authError = currentParams?.get('auth_error');
      const targetParams = new URLSearchParams();
      if (authError) targetParams.set('auth_error', authError);
      else if (reason) targetParams.set('reason', reason);
      const query = targetParams.toString();
      router.replace(query ? `/login?${query}` : '/login');
    },
    [router],
  );

  useEffect(() => {
    const manager = new WebSessionManager({
      onSessionChanged: (nextSession: ActiveWebSession | null, notice?: string) => {
        setSession(nextSession);
        if (!nextSession) {
          setTenants([]);
          setModules([]);
          setDevices([]);
          setWorkspaceLoadError(null);
          if (notice) {
            redirectToLogin('expired');
          }
        }
      },
    });
    sessionManagerRef.current = manager;
    configureSessionBridge(manager);

    let cancelled = false;
    void manager
      .restoreSession()
      .then(async (restored) => {
        if (cancelled) return;
        if (!restored) {
          redirectToLogin();
          return;
        }
        await loadAuthenticatedWorkspace(restored.accessToken);
      })
      .finally(() => {
        if (!cancelled) {
          setRestoringSession(false);
        }
      });

    return () => {
      cancelled = true;
      configureSessionBridge(null);
      manager.dispose();
      sessionManagerRef.current = null;
    };
  }, [loadAuthenticatedWorkspace, redirectToLogin]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const snap = await fetchPublicPlatformStatus();
      setHealth(snap.health);
      setSystemInfo(snap.systemInfo);
      setApiReachable(snap.apiReachable);
      const token = sessionManagerRef.current?.getAccessToken() ?? session?.accessToken;
      if (token) {
        await loadAuthenticatedWorkspace(token);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleResetDemo() {
    if (!sessionManagerRef.current) return;
    setResettingDemo(true);
    setFeedback(null);
    try {
      const result = await sessionManagerRef.current.resetDemoWorkspace();
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message });
        return;
      }
      const token = sessionManagerRef.current.getAccessToken() ?? session?.accessToken;
      if (token) {
        await loadAuthenticatedWorkspace(token);
      }
      setDemoResetEpoch((prev) => prev + 1);
      setFeedback({
        kind: 'ok',
        text: 'Demo sandbox restored to clean initial sample data.',
      });
    } finally {
      setResettingDemo(false);
    }
  }

  async function handleLogout() {
    if (!session) return;
    if (sessionManagerRef.current) {
      await sessionManagerRef.current.logout();
    } else {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }).catch(() => {});
      setSession(null);
      setTenants([]);
      setModules([]);
      setDevices([]);
      setWorkspaceLoadError(null);
    }
    router.replace('/login?reason=signed_out');
  }

  async function handleRevokeSession(targetSessionId: string) {
    const token = sessionManagerRef.current?.getAccessToken() ?? session?.accessToken;
    if (!token) return;
    setRevokingSessionId(targetSessionId);
    setFeedback(null);
    try {
      await apiRequest(token, `/me/sessions/${targetSessionId}`, { method: 'DELETE' });
      setFeedback({ kind: 'ok', text: 'Device session revoked.' });
      await loadAuthenticatedWorkspace(token);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to revoke session',
      });
    } finally {
      setRevokingSessionId(null);
    }
  }

  async function handleRevokeOtherSessions() {
    const token = sessionManagerRef.current?.getAccessToken() ?? session?.accessToken;
    if (!token) return;
    setRevokingSessionId('others');
    setFeedback(null);
    try {
      await apiRequest(token, '/me/sessions/revoke-others', { method: 'POST' });
      setFeedback({ kind: 'ok', text: 'All other device sessions were revoked.' });
      await loadAuthenticatedWorkspace(token);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to revoke other sessions',
      });
    } finally {
      setRevokingSessionId(null);
    }
  }

  async function handleCreateTenant(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setFeedback(null);

    const parsed = CreateTenantSchema.safeParse({
      name: tenantName,
      slug: tenantSlug || normalizeSlug(tenantName),
      plan: 'STARTER',
      status: 'TRIAL',
      defaultCurrency: 'USD',
      defaultTimezone: 'UTC',
      defaultLocale: 'en-US',
    });

    if (!parsed.success) {
      setFeedback({
        kind: 'err',
        text: parsed.error.issues.map((i) => i.message).join('; '),
      });
      return;
    }

    setSubmitting(true);
    try {
      const token = sessionManagerRef.current?.getAccessToken() ?? session.accessToken;
      const created = await apiRequest<TenantRecord>(token, '/tenants', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      setTenantName('');
      setTenantSlug('');
      setFeedback({ kind: 'ok', text: `Provisioned tenant "${created.name}" as Owner` });
      await loadAuthenticatedWorkspace(
        sessionManagerRef.current?.getAccessToken() ?? token,
      );
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to create tenant',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const dbStatus = health.details?.database?.status ?? health.info?.database?.status ?? 'unknown';
  const redisStatus = health.details?.redis?.status ?? health.info?.redis?.status ?? 'unknown';

  if (restoringSession || !session) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 px-4 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white">
          <Layers className="h-5 w-5" />
        </div>
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
          <span>
            {restoringSession ? 'Restoring your authenticated session...' : 'Redirecting to sign in...'}
          </span>
        </div>
        {!restoringSession && (
          <Link
            href="/login"
            className="text-xs font-medium text-teal-700 hover:text-teal-800"
          >
            Continue to sign in
          </Link>
        )}
      </div>
    );
  }

  const activeOtherSessionsCount = devices.filter((d) => !d.isCurrent && !d.revokedAt).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-teal-700">
            <Layers className="h-4 w-4" />
            <span>SalesFlow ERP Workspace</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Multi-Tenant Operations &amp; Access Console
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {session.user.isPlatformOperator && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900 hover:bg-teal-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
              <span>Admin Console</span>
            </Link>
          )}
          <a
            href={`${apiRoot}/api/docs`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            OpenAPI Docs
          </a>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {session.user.isDemo && (
        <DemoModeBanner
          variant="workspace"
          userEmail={session.user.email}
          userDisplayName={session.user.displayName}
          tenantLabel={tenants[0]?.name}
          resetting={resettingDemo}
          onResetDemo={() => void handleResetDemo()}
        />
      )}

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {workspaceLoadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>Unable to load some workspace data: {workspaceLoadError}</span>
          <button
            type="button"
            onClick={() => void loadAuthenticatedWorkspace(session.accessToken)}
            className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
          >
            Retry
          </button>
        </div>
      )}

      <section key={demoResetEpoch} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <UserAvatar
              displayName={session.user.displayName}
              avatarUrl={session.user.avatarUrl}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-900">{session.user.displayName}</p>
                {session.user.isDemo && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 uppercase">
                    DEMO
                  </span>
                )}
              </div>
              <p className="font-mono text-xs text-slate-500">
                {session.user.email} · Session {session.sessionId.slice(0, 8)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setWorkspaceView('ai')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'ai' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                <span>AI Copilot</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('workflows')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'workflows' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                <span>Workflows &amp; Automation</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('retail')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'retail' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                <span>Retail Extension</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('travel')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'travel' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Plane className="h-3.5 w-3.5" />
                <span>Travel Extension</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('sales')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'sales' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                <span>Sales &amp; Invoicing</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('accounting')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'accounting' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Landmark className="h-3.5 w-3.5" />
                <span>Accounting &amp; GL</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('operations')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'operations' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Boxes className="h-3.5 w-3.5" />
                <span>Catalog, Stock &amp; Supply</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('crm')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'crm' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Briefcase className="h-3.5 w-3.5" />
                <span>CRM Workspace</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceView('platform')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                  workspaceView === 'platform' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>Tenants &amp; Security</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {workspaceView === 'ai' ? (
          <AiWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'workflows' ? (
          <WorkflowsWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'retail' ? (
          <RetailWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'travel' ? (
          <TravelWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'sales' ? (
          <SalesWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'accounting' ? (
          <AccountingWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'operations' ? (
          <OperationsWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : workspaceView === 'crm' ? (
          <CrmWorkspace
            accessToken={session.accessToken}
            tenants={tenants}
            onNotify={handleNotify}
            onTenantRefresh={() => loadAuthenticatedWorkspace(session.accessToken)}
          />
        ) : (
          <div className="space-y-6">
            <section className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">NestJS API Status</span>
                  <Server className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  {apiReachable ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="h-5 w-5 text-amber-600" />
                  )}
                  <span className="text-lg font-semibold text-slate-900">
                    {apiReachable ? `Online (${systemInfo?.environment ?? 'unknown'})` : 'Offline'}
                  </span>
                </div>
                <p className="mt-2 font-mono text-xs text-slate-500">
                  {systemInfo ? `v${systemInfo.version} · API v${systemInfo.apiVersion}` : apiRoot || '/api/v1'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">PostgreSQL + RLS</span>
                  <Database className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-full ${
                      dbStatus === 'up' ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  <span className="text-lg font-semibold capitalize text-slate-900">{dbStatus}</span>
                </div>
                <p className="mt-2 text-xs text-slate-500">Forced Row-Level Security policies</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">Redis &amp; BullMQ</span>
                  <Activity className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-full ${
                      redisStatus === 'up' ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  <span className="text-lg font-semibold capitalize text-slate-900">{redisStatus}</span>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Auth mailer &amp; OAuth PKCE state backend
                </p>
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Building2 className="h-4 w-4 text-teal-700" />
                  <span>Authorized Tenants ({tenants.length})</span>
                </h2>

                <form onSubmit={handleCreateTenant} className="mt-4 grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Tenant name"
                    value={tenantName}
                    onChange={(e) => setTenantName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    required
                  />
                  <input
                    type="text"
                    placeholder={tenantName ? normalizeSlug(tenantName) : 'tenant-slug'}
                    value={tenantSlug}
                    onChange={(e) => setTenantSlug(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    Create Tenant
                  </button>
                </form>

                <div className="mt-5 divide-y divide-slate-100">
                  {tenants.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-500">
                      No tenants yet. Provision a new organization or accept an invitation.
                    </p>
                  ) : (
                    tenants.map((tenant) => (
                      <div key={tenant.id} className="flex items-center justify-between py-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{tenant.name}</p>
                          <p className="font-mono text-xs text-slate-500">
                            {tenant.slug} · {tenant.defaultCurrency}
                          </p>
                        </div>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {tenant.plan} · {tenant.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-6">
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <Smartphone className="h-4 w-4 text-teal-700" />
                      <span>Active &amp; Recent Sessions ({devices.length})</span>
                    </h2>
                    {activeOtherSessionsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeOtherSessions()}
                        disabled={revokingSessionId !== null}
                        className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {revokingSessionId === 'others' ? 'Revoking...' : 'Revoke other sessions'}
                      </button>
                    )}
                  </div>
                  <div className="mt-3 divide-y divide-slate-100">
                    {devices.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">
                            {d.deviceName || d.deviceType}{' '}
                            {d.isCurrent && (
                              <span className="ml-1 rounded bg-teal-50 px-1.5 py-0.5 text-teal-800">
                                Current
                              </span>
                            )}
                          </p>
                          <p className="truncate font-mono text-slate-500">
                            {d.ipAddress || 'unknown IP'} · {d.deviceType}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className={d.revokedAt ? 'text-rose-600' : 'text-emerald-700'}>
                            {d.revokedAt ? 'Revoked' : 'Active'}
                          </span>
                          {!d.revokedAt && !d.isCurrent && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeSession(d.id)}
                              disabled={revokingSessionId !== null}
                              className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {revokingSessionId === d.id ? 'Revoking...' : 'Revoke'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                    <Layers className="h-4 w-4 text-teal-700" />
                    <span>Platform Module Catalog ({modules.length})</span>
                  </h2>
                  <div className="mt-3 divide-y divide-slate-100">
                    {modules.map((mod) => (
                      <div key={mod.id} className="flex items-center justify-between py-2 text-xs">
                        <span className="font-medium text-slate-900">{mod.name}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                          {mod.key}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
