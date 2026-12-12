'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { useErp } from '@/features/store/useErp';
import {
  createClient,
  isSupabaseConfiguredInBrowser,
} from '@/lib/supabase/client';
import { hydrateBrowserPublicConfig } from '@/lib/runtime-config';

export default function ResetPasswordPage() {
  const router = useRouter();
  const { authMode, syncSession } = useErp();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (authMode === 'disabled') {
      router.replace('/');
      return;
    }
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      if (!isSupabaseConfiguredInBrowser()) {
        await hydrateBrowserPublicConfig();
      }
      if (!active) return;
      if (!isSupabaseConfiguredInBrowser()) {
        setReady(true);
        setHasSession(false);
        return;
      }

      const supabase = createClient();
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setHasSession(Boolean(data.session?.access_token));
      setReady(true);

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(
        (_event: AuthChangeEvent, session: Session | null) => {
          if (!active) return;
          setHasSession(Boolean(session?.access_token));
          setReady(true);
        },
      );
      unsubscribe = () => subscription.unsubscribe();
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [authMode, router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!isSupabaseConfiguredInBrowser()) {
      setError('Supabase is not configured in the environment.');
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updateErr } = await supabase.auth.updateUser({
        password,
      });
      if (updateErr) throw updateErr;

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session) {
        await syncSession(session);
      }
      setSuccess(true);
      window.setTimeout(() => {
        router.replace('/');
        router.refresh();
      }, 1200);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update password.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (authMode === 'disabled') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
        <div className="rounded-2xl border border-[#e6e5f5] bg-white px-6 py-4 text-sm font-medium text-navy-900 shadow-sm">
          Entering SalesFlow ERP...
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
      <div className="w-full max-w-md overflow-hidden rounded-[24px] border border-[#e6e5f5] bg-white shadow-xl">
        <div className="bg-navy-900 px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-600 text-sm font-bold text-white">
              SF
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                Reset Your Password
              </h1>
              <p className="text-xs text-[#a6a8c6]">
                SalesFlow ERP Account Security
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          {!ready ? (
            <p className="text-sm text-[#64657e]">
              Verifying password recovery session...
            </p>
          ) : success ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Password updated successfully. Redirecting you to your ERP
                  workspace...
                </span>
              </div>
              <Link
                href="/"
                className="block w-full rounded-xl bg-lavender-600 px-4 py-2.5 text-center text-sm font-semibold text-white transition hover:bg-lavender-700"
              >
                Continue to Dashboard
              </Link>
            </div>
          ) : !hasSession ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  This password reset link is invalid or has expired. Please
                  request a new reset email from the sign-in screen.
                </span>
              </div>
              <Link
                href="/login"
                className="block w-full rounded-xl bg-lavender-600 px-4 py-2.5 text-center text-sm font-semibold text-white transition hover:bg-lavender-700"
              >
                Back to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {error && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="new-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  New Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8a8ba6]" />
                  <input
                    id="new-password"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full rounded-xl border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8a8ba6]" />
                  <input
                    id="confirm-password"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full rounded-xl border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-lavender-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-lavender-700 disabled:opacity-50"
              >
                {busy ? 'Updating password...' : 'Update Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
