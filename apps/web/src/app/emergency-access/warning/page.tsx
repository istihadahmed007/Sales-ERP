'use client';

import { AlertTriangle, ArrowRight, CheckSquare, Loader2, LogOut } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { normalizeUserNextPath } from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';
import { normalizeAdminNextPath } from '@/lib/platform-admin-client';
import { configureSessionBridge, WebSessionManager } from '@/lib/web-session';

function EmergencyAccessWarningContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromAdmin = searchParams?.get('from') === '/admin/login';
  const nextPath = fromAdmin
    ? normalizeAdminNextPath(searchParams?.get('next'))
    : normalizeUserNextPath(searchParams?.get('next'));

  const managerRef = useRef<WebSessionManager | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const manager = new WebSessionManager();
    managerRef.current = manager;
    configureSessionBridge(manager);

    let cancelled = false;
    void manager
      .restoreSession()
      .then((restored) => {
        if (cancelled) return;
        if (!restored) {
          router.replace('/login?reason=expired');
          return;
        }
        setUserEmail(restored.user.email);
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
  }, [router]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await managerRef.current?.logout();
      router.replace('/login?reason=signed_out');
    } finally {
      setSigningOut(false);
    }
  }

  if (checkingSession) {
    return (
      <AuthShell
        variant={fromAdmin ? 'admin' : 'user'}
        title="Emergency recovery notice"
        subtitle="Verifying your authenticated recovery session..."
      >
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
          <span>Confirming active session...</span>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      variant={fromAdmin ? 'admin' : 'user'}
      title="Emergency access active"
      subtitle="Immediate security remediation is required for this session."
    >
      <div
        role="alert"
        className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="space-y-2">
            <p className="font-semibold">
              Emergency access was used. Disable emergency access and configure Google OAuth before
              continuing.
            </p>
            {userEmail && (
              <p className="text-xs text-amber-900">
                Authenticated account: <span className="font-mono font-medium">{userEmail}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
        <p className="font-semibold text-slate-900">Required post-recovery actions:</p>
        <ol className="list-decimal space-y-1.5 pl-4">
          <li>
            Set <code className="rounded bg-white px-1 py-0.5 font-mono">EMERGENCY_ACCESS_ENABLED=false</code> and remove or rotate{' '}
            <code className="rounded bg-white px-1 py-0.5 font-mono">EMERGENCY_ACCESS_CODE</code> in
            your API environment.
          </li>
          <li>
            Verify <code className="rounded bg-white px-1 py-0.5 font-mono">GOOGLE_OAUTH_CLIENT_ID</code>,{' '}
            <code className="rounded bg-white px-1 py-0.5 font-mono">GOOGLE_OAUTH_CLIENT_SECRET</code>,
            and <code className="rounded bg-white px-1 py-0.5 font-mono">GOOGLE_OAUTH_REDIRECT_URI</code> point to your web{' '}
            <code className="rounded bg-white px-1 py-0.5 font-mono">/api/auth/google/callback</code>{' '}
            endpoint.
          </li>
          <li>
            Confirm Redis connectivity in production so OAuth PKCE state persists reliably.
          </li>
        </ol>
      </div>

      <label className="mt-5 flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
        />
        <span>
          I understand that emergency access must be disabled and Google OAuth must be restored.
        </span>
      </label>

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={!acknowledged}
          onClick={() => router.replace(nextPath)}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckSquare className="h-4 w-4" />
          <span>Continue to application</span>
          <ArrowRight className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" />
          <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
        </button>
      </div>
    </AuthShell>
  );
}

export default function EmergencyAccessWarningPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading recovery notice...
        </div>
      }
    >
      <EmergencyAccessWarningContent />
    </Suspense>
  );
}
