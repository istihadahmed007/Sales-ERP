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
  KeyRound,
  Landmark,
  Layers,
  LogOut,
  Plane,
  RefreshCw,
  Server,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  Store,
  Zap,
} from 'lucide-react';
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
import { CrmWorkspace } from '@/components/crm/crm-workspace';
import { OperationsWorkspace } from '@/components/operations/operations-workspace';
import { RetailWorkspace } from '@/components/retail/retail-workspace';
import { SalesWorkspace } from '@/components/sales/sales-workspace';
import { TravelWorkspace } from '@/components/travel/travel-workspace';
import { WorkflowsWorkspace } from '@/components/workflows/workflows-workspace';
import { CreateTenantSchema, LoginSchema, RegisterSchema } from '@salesflow/contracts';
import { normalizeSlug } from '@salesflow/shared';

interface Props {
  initialHealth: ApiHealthReport;
  initialSystemInfo: SystemInfoPayload | null;
  initialReachable: boolean;
}

export function FoundationDashboard({
  initialHealth,
  initialSystemInfo,
  initialReachable,
}: Props) {
  const [health, setHealth] = useState<ApiHealthReport>(initialHealth);
  const [systemInfo, setSystemInfo] = useState<SystemInfoPayload | null>(initialSystemInfo);
  const [apiReachable, setApiReachable] = useState<boolean>(initialReachable);
  const [refreshing, setRefreshing] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const sessionManagerRef = useRef<WebSessionManager | null>(null);

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'verify'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [verificationToken, setVerificationToken] = useState('');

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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('auth_error');
    if (!authError) return;

    const messages: Record<string, string> = {
      google_cancelled: 'Google sign-in was cancelled.',
      google_failed: 'Google sign-in could not be completed. Please try again.',
      google_unavailable: 'Google sign-in is not configured or is temporarily unavailable.',
    };
    setFeedback({
      kind: 'err',
      text: messages[authError] ?? 'Authentication could not be completed.',
    });
    params.delete('auth_error');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
  }, []);

  useEffect(() => {
    const manager = new WebSessionManager({
      onSessionChanged: (nextSession: ActiveWebSession | null, notice?: string) => {
        setSession(nextSession);
        if (!nextSession) {
          setTenants([]);
          setModules([]);
          setDevices([]);
          setWorkspaceLoadError(null);
        }
        if (notice) {
          setFeedback({ kind: 'err', text: notice });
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
        if (restored) {
          await loadAuthenticatedWorkspace(restored.accessToken);
        }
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
  }, [loadAuthenticatedWorkspace]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const snap = await fetchPublicPlatformStatus();
      setHealth(snap.health);
      setSystemInfo(snap.systemInfo);
      setApiReachable(snap.apiReachable);
      if (session) {
        await loadAuthenticatedWorkspace(session.accessToken);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    try {
      if (authMode === 'register') {
        const parsed = RegisterSchema.safeParse({ email, password, firstName, lastName });
        if (!parsed.success) {
          setFeedback({
            kind: 'err',
            text: parsed.error.issues.map((i) => i.message).join('; '),
          });
          return;
        }
        const res = await fetch(`${apiRoot}/api/v1/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(parsed.data),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          setFeedback({ kind: 'err', text: json?.error?.message || 'Registration failed' });
          return;
        }
        setFeedback({
          kind: 'ok',
          text: 'Account created. Check your verification email to activate before logging in.',
        });
        setAuthMode('verify');
        return;
      }

      if (authMode === 'verify') {
        const res = await fetch(`${apiRoot}/api/v1/auth/verify-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: verificationToken }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          setFeedback({ kind: 'err', text: json?.error?.message || 'Verification failed' });
          return;
        }
        setFeedback({ kind: 'ok', text: 'Email verified. You can now sign in.' });
        setAuthMode('login');
        return;
      }

      const parsed = LoginSchema.safeParse({ email, password, deviceType: 'WEB' });
      if (!parsed.success) {
        setFeedback({
          kind: 'err',
          text: parsed.error.issues.map((i) => i.message).join('; '),
        });
        return;
      }

      const manager = sessionManagerRef.current ?? new WebSessionManager();
      const loginResult = await manager.login({
        email: parsed.data.email,
        password: parsed.data.password,
        deviceType: 'WEB',
      });
      if (!loginResult.ok) {
        setFeedback({ kind: 'err', text: loginResult.message });
        return;
      }

      setSession(loginResult.session);
      setPassword('');
      setFeedback({ kind: 'ok', text: `Signed in as ${loginResult.session.user.email}` });
      await loadAuthenticatedWorkspace(loginResult.session.accessToken);
    } catch {
      setFeedback({ kind: 'err', text: 'API is unreachable.' });
    } finally {
      setSubmitting(false);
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
    setFeedback({ kind: 'ok', text: 'Session revoked and signed out.' });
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
      const created = await apiRequest<TenantRecord>(session.accessToken, '/tenants', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      setTenantName('');
      setTenantSlug('');
      setFeedback({ kind: 'ok', text: `Provisioned tenant "${created.name}" as Owner` });
      await loadAuthenticatedWorkspace(
        sessionManagerRef.current?.getAccessToken() ?? session.accessToken,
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

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 space-y-8">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-teal-700 uppercase">
            <Layers className="h-4 w-4" />
            <span>SalesFlow ERP · Identity &amp; Tenant Platform</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Multi-Tenant Access Control &amp; Workspace Console
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Authenticated multi-tenant organization, scoped RBAC, PostgreSQL RLS, and session
            control plane.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <a
            href={`${apiRoot}/api/docs`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            OpenAPI Docs
          </a>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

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

      {feedback && (
        <div
          className={`rounded-lg px-4 py-3 text-sm ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {workspaceLoadError && session && (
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

      {restoringSession ? (
        <section className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          Restoring your authenticated session...
        </section>
      ) : !session ? (
        <section className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <KeyRound className="h-4 w-4 text-teal-700" />
              <span>
                {authMode === 'login'
                  ? 'Sign in to SalesFlow ERP'
                  : authMode === 'register'
                    ? 'Create your account'
                    : 'Verify email token'}
              </span>
            </h2>
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`rounded px-2 py-1 ${authMode === 'login' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`rounded px-2 py-1 ${authMode === 'register' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Register
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('verify')}
                className={`rounded px-2 py-1 ${authMode === 'verify' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Verify
              </button>
            </div>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-3">
            {authMode === 'verify' ? (
              <input
                type="text"
                placeholder="Paste email verification token"
                value={verificationToken}
                onChange={(e) => setVerificationToken(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                required
              />
            ) : (
              <>
                {authMode === 'register' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      placeholder="First name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Last name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      required
                    />
                  </div>
                )}
                <input
                  type="email"
                  placeholder="Work email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  required
                />
                <input
                  type="password"
                  placeholder="Password (10+ chars, mixed case, digit, symbol)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  required
                />
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting
                ? 'Processing...'
                : authMode === 'login'
                  ? 'Sign In'
                  : authMode === 'register'
                    ? 'Register Account'
                    : 'Verify Email'}
            </button>
          </form>

          {authMode === 'login' && (
            <div className="mt-5 space-y-3">
              <div className="relative flex items-center">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="px-3 text-xs text-slate-500">OR CONTINUE WITH</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              <a
                href="/api/auth/google"
                className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2"
              >
                <span
                  aria-hidden="true"
                  className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 text-sm font-bold text-[#4285F4]"
                >
                  G
                </span>
                Continue with Google
              </a>
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-6 py-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">{session.user.displayName}</p>
              <p className="font-mono text-xs text-slate-500">
                {session.user.email} · Session {session.sessionId.slice(0, 8)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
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
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Smartphone className="h-4 w-4 text-teal-700" />
                  <span>Active &amp; Recent Sessions ({devices.length})</span>
                </h2>
                <div className="mt-3 divide-y divide-slate-100">
                  {devices.map((d) => (
                    <div key={d.id} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <p className="font-medium text-slate-900">
                          {d.deviceName || d.deviceType}{' '}
                          {d.isCurrent && (
                            <span className="ml-1 rounded bg-teal-50 px-1.5 py-0.5 text-teal-800">
                              Current
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-slate-500">
                          {d.ipAddress || 'unknown IP'} · {d.deviceType}
                        </p>
                      </div>
                      <span className={d.revokedAt ? 'text-rose-600' : 'text-emerald-700'}>
                        {d.revokedAt ? 'Revoked' : 'Active'}
                      </span>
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
          )}
        </section>
      )}
    </div>
  );
}
