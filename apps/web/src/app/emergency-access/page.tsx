'use client';

import { EmergencyAccessSchema } from '@salesflow/contracts';
import { AlertCircle, AlertTriangle, Loader2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { normalizeUserNextPath } from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';
import { PasswordInput } from '@/components/auth/password-input';
import { normalizeAdminNextPath } from '@/lib/platform-admin-client';
import { configureSessionBridge, WebSessionManager } from '@/lib/web-session';

function EmergencyAccessContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromParam = searchParams?.get('from') === '/admin/login' ? '/admin/login' : '/login';
  const nextPath =
    fromParam === '/admin/login'
      ? normalizeAdminNextPath(searchParams?.get('next'))
      : normalizeUserNextPath(searchParams?.get('next'));

  const managerRef = useRef<WebSessionManager | null>(null);
  const [email, setEmail] = useState('');
  const [emergencyCode, setEmergencyCode] = useState('');
  const [deviceName, setDeviceName] = useState('Emergency Recovery Browser');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const manager = new WebSessionManager();
    managerRef.current = manager;
    configureSessionBridge(manager);
    return () => {
      configureSessionBridge(null);
      manager.dispose();
      managerRef.current = null;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const parsed = EmergencyAccessSchema.safeParse({
      email,
      emergencyCode,
      deviceName,
      deviceType: 'WEB',
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues.map((issue) => issue.message).join('; '));
      return;
    }

    setSubmitting(true);
    try {
      const manager = managerRef.current ?? new WebSessionManager();
      managerRef.current = manager;
      configureSessionBridge(manager);

      const result = await manager.emergencyLogin({
        email: parsed.data.email,
        emergencyCode: parsed.data.emergencyCode,
        deviceName: parsed.data.deviceName,
        deviceType: 'WEB',
      });

      if (!result.ok) {
        setErrorMsg(result.message);
        return;
      }

      setEmergencyCode('');
      const warningParams = new URLSearchParams();
      warningParams.set('next', nextPath);
      if (fromParam === '/admin/login') {
        warningParams.set('from', '/admin/login');
      }
      router.replace(`/emergency-access/warning?${warningParams.toString()}`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? `Unable to reach authentication service: ${err.message}`
          : 'Unable to reach authentication service.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      variant={fromParam === '/admin/login' ? 'admin' : 'user'}
      title="Emergency access recovery"
      subtitle="Temporary sign-in for an existing verified account when Google OAuth is unavailable."
      topRightLink={{ href: fromParam, label: 'Back to sign in' }}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href={fromParam} className="font-medium text-teal-700 hover:text-teal-800">
            Return to standard sign in
          </Link>
          <span className="text-slate-500">Rate-limited and audited recovery access</span>
        </div>
      }
    >
      <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-950">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <span>
          Restricted recovery flow. Only existing, email-verified active accounts may authenticate,
          and every attempt is recorded in the security audit log.
        </span>
      </div>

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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="emergency-email" className="block text-sm font-medium text-slate-700">
            Verified account email
          </label>
          <input
            id="emergency-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
          />
        </div>

        <PasswordInput
          id="emergency-code"
          label="Emergency access code"
          value={emergencyCode}
          onChange={setEmergencyCode}
          autoComplete="off"
          placeholder="Enter server-configured emergency code"
        />

        <div>
          <label htmlFor="emergency-device" className="block text-sm font-medium text-slate-700">
            Device name
          </label>
          <input
            id="emergency-device"
            type="text"
            required
            maxLength={120}
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder="Recovery workstation"
            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus:ring-2 focus:ring-slate-900/20 focus:outline-none disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-amber-400" />
          )}
          <span>{submitting ? 'Verifying recovery credentials...' : 'Sign in with emergency access'}</span>
        </button>
      </form>
    </AuthShell>
  );
}

export default function EmergencyAccessPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading emergency recovery...
        </div>
      }
    >
      <EmergencyAccessContent />
    </Suspense>
  );
}
