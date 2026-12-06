'use client';

import { LoginSchema } from '@salesflow/contracts';
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { AdminUnauthorizedScreen } from '@/components/admin/admin-auth-context';
import { resolveAuthErrorMessage, resolveAuthNoticeMessage } from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';
import { DemoLoginPanel } from '@/components/auth/demo-login-panel';
import { GoogleSignInButton } from '@/components/auth/google-signin-button';
import { PasswordInput } from '@/components/auth/password-input';
import {
  normalizeAdminNextPath,
  PlatformAdminApiError,
  verifyPlatformAdminIdentity,
} from '@/lib/platform-admin-client';
import { configureSessionBridge, WebSessionManager } from '@/lib/web-session';

function AdminLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = normalizeAdminNextPath(searchParams?.get('next'));
  const managerRef = useRef<WebSessionManager | null>(null);

  const [checkingSession, setCheckingSession] = useState(true);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);
  const [unauthorizedReason, setUnauthorizedReason] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    const authErr = resolveAuthErrorMessage(searchParams?.get('auth_error'));
    if (authErr) return authErr;
    if (searchParams?.get('reason') === 'expired') {
      return resolveAuthNoticeMessage('expired');
    }
    return null;
  });
  const [infoMsg, setInfoMsg] = useState<string | null>(() => {
    const reason = searchParams?.get('reason');
    if (reason === 'signed_out' || reason === 'bootstrapped') {
      return resolveAuthNoticeMessage(reason);
    }
    return null;
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('auth_error') || params.has('reason')) {
      params.delete('auth_error');
      params.delete('reason');
      const query = params.toString();
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
      );
    }
  }, []);

  useEffect(() => {
    const manager = new WebSessionManager();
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
            setErrorMsg((prev) => prev ?? refreshErr);
          }
          return;
        }
        try {
          await verifyPlatformAdminIdentity(restored.accessToken);
          if (!cancelled) {
            router.replace(nextPath);
          }
        } catch (err) {
          if (cancelled) return;
          if (err instanceof PlatformAdminApiError && err.status === 403) {
            setUnauthorizedEmail(restored.user.email);
            setUnauthorizedReason(err.message);
          } else if (err instanceof Error && err.message) {
            setErrorMsg((prev) => prev ?? err.message);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
      configureSessionBridge(null);
      manager.dispose();
      managerRef.current = null;
    };
  }, [nextPath, router]);

  async function handleSwitchAccount() {
    setSigningOut(true);
    try {
      await managerRef.current?.logout();
      setUnauthorizedEmail(null);
      setUnauthorizedReason(null);
      setInfoMsg('Previous session cleared. Sign in with a Platform Super Admin account.');
      setErrorMsg(null);
    } finally {
      setSigningOut(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const parsed = LoginSchema.safeParse({ email, password, deviceType: 'WEB' });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    const manager = managerRef.current ?? new WebSessionManager();
    managerRef.current = manager;
    configureSessionBridge(manager);

    setSubmitting(true);
    try {
      const result = await manager.login({
        email: parsed.data.email,
        password: parsed.data.password,
        deviceType: 'WEB',
      });

      if (!result.ok) {
        setErrorMsg(result.message);
        return;
      }

      try {
        await verifyPlatformAdminIdentity(result.session.accessToken);
        setPassword('');
        router.replace(nextPath);
      } catch (verifyErr) {
        if (verifyErr instanceof PlatformAdminApiError && verifyErr.status === 403) {
          setUnauthorizedEmail(result.session.user.email);
          setUnauthorizedReason(verifyErr.message);
          setPassword('');
          return;
        }
        setErrorMsg(
          verifyErr instanceof Error
            ? verifyErr.message
            : 'Unable to verify Platform Super Admin privileges',
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? `Authentication service is unreachable: ${err.message}`
          : 'Authentication service is unreachable.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoAdminLogin() {
    setErrorMsg(null);
    setInfoMsg(null);
    const manager = managerRef.current ?? new WebSessionManager();
    managerRef.current = manager;
    configureSessionBridge(manager);

    setSubmitting(true);
    try {
      const result = await manager.demoLogin({
        accountType: 'PLATFORM_ADMIN',
        deviceType: 'WEB',
      });
      if (!result.ok) {
        setErrorMsg(result.message);
        return;
      }
      await verifyPlatformAdminIdentity(result.session.accessToken);
      setPassword('');
      router.replace(nextPath);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to start Demo Platform Super Admin session.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInitializePlatformAdmin(bootstrapSecret: string) {
    const mgr = managerRef.current;
    if (!mgr) {
      return { ok: false as const, message: 'Active session manager unavailable' };
    }
    const result = await mgr.initializeFirstPlatformAdmin({ bootstrapSecret });
    if (result.ok) {
      setUnauthorizedEmail(null);
      setUnauthorizedReason(null);
      setErrorMsg(null);
      setInfoMsg(
        'Platform Super Admin privileges initialized. Sign in again to open the Admin Console.',
      );
    }
    return result;
  }

  if (checkingSession) {
    return (
      <AuthShell
        variant="admin"
        title="Platform Super Admin sign in"
        subtitle="Checking active administrator authorization..."
        topRightLink={{ href: '/login', label: 'Workspace Sign In' }}
      >
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
          <span>Verifying active administrator session...</span>
        </div>
      </AuthShell>
    );
  }

  if (unauthorizedEmail) {
    return (
      <AdminUnauthorizedScreen
        email={unauthorizedEmail}
        reason={unauthorizedReason}
        onSwitchAccount={() => void handleSwitchAccount()}
        signingOut={signingOut}
        onInitializePlatformAdmin={handleInitializePlatformAdmin}
      />
    );
  }

  return (
    <AuthShell
      variant="admin"
      title="Platform Super Admin sign in"
      subtitle="Restricted to verified platform operators with backend operator privileges."
      topRightLink={{ href: '/login', label: 'Workspace Sign In' }}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Standard ERP user?{' '}
            <Link href="/login" className="font-medium text-teal-700 hover:text-teal-800">
              Go to workspace sign in
            </Link>
          </span>
          <div className="flex items-center gap-3">
            <Link
              href={`/emergency-access?from=/admin/login&next=${encodeURIComponent(nextPath)}`}
              className="text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-700"
            >
              Emergency access
            </Link>
            <span>Database-verified operator authorization</span>
          </div>
        </div>
      }
    >
      {infoMsg && (
        <div
          role="status"
          aria-live="polite"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{infoMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          aria-live="assertive"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="space-y-4">
        <DemoLoginPanel
          variant="admin"
          disabled={submitting}
          onSelectDemoAccount={() => handleDemoAdminLogin()}
        />

        <GoogleSignInButton from="/admin/login" nextPath={nextPath} disabled={submitting} />

        <div className="relative flex items-center py-1">
          <div className="h-px flex-1 bg-slate-200" />
          <span className="px-3 text-xs text-slate-500">or sign in with operator credentials</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="admin-email" className="block text-sm font-medium text-slate-700">
            Administrator email
          </label>
          <input
            id="admin-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="operator@company.com"
            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
          />
        </div>

        <PasswordInput
          id="admin-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Enter administrator password"
          labelRight={
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-teal-700 hover:text-teal-800"
            >
              Forgot password?
            </Link>
          }
        />

        <button
          type="submit"
          disabled={submitting}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus:ring-2 focus:ring-slate-900/20 focus:outline-none disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-teal-400" />
          )}
          <span>{submitting ? 'Verifying administrator...' : 'Sign in to Admin Console'}</span>
        </button>
      </form>
    </AuthShell>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading administrator sign-in...
        </div>
      }
    >
      <AdminLoginContent />
    </Suspense>
  );
}
