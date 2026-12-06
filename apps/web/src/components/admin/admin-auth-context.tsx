'use client';

import {
  AlertTriangle,
  ArrowLeft,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  normalizeAdminNextPath,
  PlatformAdminApiError,
  type PlatformOperatorProfile,
  verifyPlatformAdminIdentity,
} from '@/lib/platform-admin-client';
import {
  type ActiveWebSession,
  configureSessionBridge,
  WebSessionManager,
} from '@/lib/web-session';

type AdminGateState = 'checking' | 'authorized' | 'unauthenticated' | 'forbidden' | 'error';

interface AdminAuthContextValue {
  gateState: AdminGateState;
  session: ActiveWebSession | null;
  operatorProfile: PlatformOperatorProfile | null;
  gateMessage: string | null;
  demoResetEpoch: number;
  refreshIdentity: () => Promise<void>;
  resetDemoWorkspace: () => Promise<{ ok: true } | { ok: false; message: string }>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) {
    throw new Error('useAdminAuth must be used inside AdminSessionGuard');
  }
  return ctx;
}

export function AdminUnauthorizedScreen({
  email,
  reason,
  onSwitchAccount,
  signingOut = false,
  onInitializePlatformAdmin,
}: {
  email?: string;
  reason?: string | null;
  onSwitchAccount: () => void;
  signingOut?: boolean;
  onInitializePlatformAdmin?: (
    bootstrapSecret: string,
  ) => Promise<{ ok: true; email: string } | { ok: false; message: string }>;
}) {
  const [showBootstrap, setShowBootstrap] = useState(false);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [bootstrapping, setBootstrapping] = useState(false);
  const [bootstrapErr, setBootstrapErr] = useState<string | null>(null);

  async function handleBootstrapSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onInitializePlatformAdmin) return;
    setBootstrapErr(null);
    setBootstrapping(true);
    try {
      const result = await onInitializePlatformAdmin(bootstrapSecret);
      setBootstrapSecret('');
      if (!result.ok) {
        setBootstrapErr(result.message);
      }
    } finally {
      setBootstrapping(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div
        role="alert"
        className="w-full max-w-lg rounded-2xl border border-rose-500/30 bg-slate-900 p-8 text-slate-100 shadow-2xl"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-white">
          Platform Super Admin Access Required
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          {reason ||
            'Your account authenticated cleanly, but the backend confirmed that Platform Super Admin (is_platform_operator) privileges are not assigned to this user.'}
        </p>
        {email && (
          <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs text-slate-300">
            Signed in as: <span className="font-mono font-medium text-white">{email}</span>
          </div>
        )}
        <p className="mt-4 text-xs leading-relaxed text-slate-400">
          Tenant Owner and workspace staff roles remain isolated from the Platform Super Admin
          control plane. To authorize an administrator, use an existing Super Admin account or run
          the server bootstrap CLI (<code className="font-mono text-slate-200">npm run admin:bootstrap</code>).
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to ERP Workspace</span>
          </Link>
          <button
            type="button"
            onClick={onSwitchAccount}
            disabled={signingOut}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500 disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" />
            <span>{signingOut ? 'Signing out...' : 'Sign out & switch account'}</span>
          </button>
        </div>

        {onInitializePlatformAdmin && (
          <div className="mt-6 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => {
                setShowBootstrap((prev) => !prev);
                setBootstrapErr(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-400 hover:text-teal-300"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>First-time Platform Super Admin setup</span>
            </button>

            {showBootstrap && (
              <form onSubmit={(e) => void handleBootstrapSubmit(e)} className="mt-3 space-y-3">
                <p className="text-xs text-slate-400">
                  If no Platform Super Admin exists yet and{' '}
                  <code className="font-mono text-slate-200">PLATFORM_ADMIN_BOOTSTRAP_SECRET</code>{' '}
                  is configured on the API, enter it below to initialize your current verified
                  account, then unset the variable after setup.
                </p>
                {bootstrapErr && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
                    {bootstrapErr}
                  </div>
                )}
                <input
                  type="password"
                  required
                  value={bootstrapSecret}
                  onChange={(e) => setBootstrapSecret(e.target.value)}
                  placeholder="Enter server PLATFORM_ADMIN_BOOTSTRAP_SECRET"
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white placeholder-slate-500 focus:border-teal-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={bootstrapping}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-teal-600 px-3.5 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-60"
                >
                  {bootstrapping ? 'Initializing...' : 'Initialize First Super Admin'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminSessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const managerRef = useRef<WebSessionManager | null>(null);

  const [gateState, setGateState] = useState<AdminGateState>('checking');
  const [session, setSession] = useState<ActiveWebSession | null>(null);
  const [operatorProfile, setOperatorProfile] = useState<PlatformOperatorProfile | null>(null);
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [demoResetEpoch, setDemoResetEpoch] = useState(0);

  const currentAdminUrl = useCallback(() => {
    const qs = searchParams?.toString();
    const raw = qs ? `${pathname}?${qs}` : pathname;
    return normalizeAdminNextPath(raw);
  }, [pathname, searchParams]);

  const redirectToLogin = useCallback(
    (reason?: string) => {
      const target = currentAdminUrl();
      const params = new URLSearchParams();
      params.set('next', target);
      if (reason) params.set('reason', reason);
      router.replace(`/admin/login?${params.toString()}`);
    },
    [currentAdminUrl, router],
  );

  const verifySessionAgainstBackend = useCallback(
    async (activeSession: ActiveWebSession) => {
      try {
        const verified = await verifyPlatformAdminIdentity(activeSession.accessToken);
        setSession(activeSession);
        setOperatorProfile(verified);
        setGateMessage(null);
        setGateState('authorized');
      } catch (err) {
        if (err instanceof PlatformAdminApiError) {
          if (err.status === 401) {
            setSession(null);
            setOperatorProfile(null);
            setGateState('unauthenticated');
            redirectToLogin('expired');
            return;
          }
          if (err.status === 403) {
            setSession(activeSession);
            setOperatorProfile(null);
            setGateMessage(err.message);
            setGateState('forbidden');
            return;
          }
          setGateMessage(err.message);
          setGateState('error');
          return;
        }
        setGateMessage('Platform API is currently unreachable.');
        setGateState('error');
      }
    },
    [redirectToLogin],
  );

  const refreshIdentity = useCallback(async () => {
    const mgr = managerRef.current;
    if (!mgr) return;
    setGateState('checking');
    const current = mgr.getCurrentSession() ?? (await mgr.restoreSession());
    if (!current) {
      setSession(null);
      setOperatorProfile(null);
      setGateState('unauthenticated');
      redirectToLogin('expired');
      return;
    }
    await verifySessionAgainstBackend(current);
  }, [redirectToLogin, verifySessionAgainstBackend]);

  const logout = useCallback(async () => {
    setSwitchingAccount(true);
    try {
      await managerRef.current?.logout();
      setSession(null);
      setOperatorProfile(null);
      router.replace('/admin/login?reason=signed_out');
    } finally {
      setSwitchingAccount(false);
    }
  }, [router]);

  useEffect(() => {
    const manager = new WebSessionManager({
      onSessionChanged: (nextSession, notice) => {
        setSession(nextSession);
        if (!nextSession) {
          setOperatorProfile(null);
          setGateState('unauthenticated');
          redirectToLogin(notice ? 'expired' : undefined);
        }
      },
    });
    managerRef.current = manager;
    configureSessionBridge(manager);

    let cancelled = false;
    void manager
      .restoreSession()
      .then(async (restored) => {
        if (cancelled) return;
        if (!restored) {
          const refreshErr = manager.getLastRefreshError();
          if (refreshErr) {
            setGateMessage(refreshErr);
            setGateState('error');
            return;
          }
          setGateState('unauthenticated');
          redirectToLogin();
          return;
        }
        await verifySessionAgainstBackend(restored);
      });

    return () => {
      cancelled = true;
      configureSessionBridge(null);
      manager.dispose();
      managerRef.current = null;
    };
  }, [redirectToLogin, verifySessionAgainstBackend]);

  const handleInitializePlatformAdmin = useCallback(
    async (bootstrapSecret: string) => {
      const mgr = managerRef.current;
      if (!mgr) {
        return { ok: false as const, message: 'Active session manager unavailable' };
      }
      const result = await mgr.initializeFirstPlatformAdmin({ bootstrapSecret });
      if (result.ok) {
        setSession(null);
        setOperatorProfile(null);
        setGateState('unauthenticated');
        redirectToLogin('bootstrapped');
      }
      return result;
    },
    [redirectToLogin],
  );

  const resetDemoWorkspace = useCallback(async () => {
    const mgr = managerRef.current;
    if (!mgr) {
      return { ok: false as const, message: 'Active session manager unavailable.' };
    }
    const result = await mgr.resetDemoWorkspace();
    if (!result.ok) {
      return { ok: false as const, message: result.message };
    }
    setDemoResetEpoch((prev) => prev + 1);
    await refreshIdentity();
    return { ok: true as const };
  }, [refreshIdentity]);

  if (gateState === 'checking' || gateState === 'unauthenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-200">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
          <p className="text-sm font-medium text-white">
            Verifying Platform Super Admin session...
          </p>
          <p className="text-xs text-slate-400">
            Validating live credentials and server authorization
          </p>
        </div>
      </div>
    );
  }

  if (gateState === 'forbidden') {
    return (
      <AdminUnauthorizedScreen
        email={session?.user.email}
        reason={gateMessage}
        onSwitchAccount={() => void logout()}
        signingOut={switchingAccount}
        onInitializePlatformAdmin={handleInitializePlatformAdmin}
      />
    );
  }

  if (gateState === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
        <div className="w-full max-w-md rounded-2xl border border-amber-500/30 bg-slate-900 p-6 text-slate-100 shadow-xl">
          <div className="flex items-center gap-3 text-amber-400">
            <AlertTriangle className="h-5 w-5" />
            <h2 className="text-base font-semibold text-white">
              Unable to Verify Platform Authorization
            </h2>
          </div>
          <p className="mt-2 text-xs text-slate-300">
            {gateMessage || 'Failed to contact the Platform Admin backend endpoint.'}
          </p>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => void refreshIdentity()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-500"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Verification</span>
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AdminAuthContext.Provider
      value={{
        gateState,
        session,
        operatorProfile,
        gateMessage,
        demoResetEpoch,
        refreshIdentity,
        resetDemoWorkspace,
        logout,
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
}
