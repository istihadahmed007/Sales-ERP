'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Lock, Mail } from 'lucide-react';
import { useErp } from '@/features/store/useErp';
import { sanitizeRedirectPath } from '@/lib/supabase/auth-redirect';
import {
  createClient,
  isSupabaseConfiguredInBrowser,
} from '@/lib/supabase/client';
import { hydrateBrowserPublicConfig } from '@/lib/runtime-config';

export default function LoginPage() {
  const router = useRouter();
  const { authMode, syncSession } = useErp();
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [nextPath, setNextPath] = useState('/');

  const [configured, setConfigured] = useState(() =>
    isSupabaseConfiguredInBrowser(),
  );

  useEffect(() => {
    if (authMode === 'disabled') {
      router.replace('/');
      return;
    }
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const safeNext = sanitizeRedirectPath(params.get('next'), '/');
    setNextPath(safeNext);
    const callbackErr = params.get('error');
    if (callbackErr) {
      setError(callbackErr);
    }
    if (!isSupabaseConfiguredInBrowser()) {
      void hydrateBrowserPublicConfig().then(() => {
        setConfigured(isSupabaseConfiguredInBrowser());
      });
    }
  }, [authMode, router]);

  const finalizeAuthenticatedSession = async (
    session: Parameters<typeof syncSession>[0],
  ) => {
    const boot = await syncSession(session);
    if (!boot) {
      throw new Error(
        'Signed in, but failed to initialize your SalesFlow ERP workspace. Please try again.',
      );
    }
    router.replace(nextPath);
    router.refresh();
  };

  const handleEmailAuth = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!configured) {
      setError(
        'Supabase URL / Publishable key are not configured in the environment.',
      );
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      if (mode === 'reset') {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          {
            redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/auth/reset-password')}`,
          },
        );
        if (resetErr) throw resetErr;
        setInfo(
          'Password reset instructions sent if an account exists for that email.',
        );
        return;
      }

      if (mode === 'signup') {
        if (password.length < 8) {
          throw new Error('Password must be at least 8 characters long.');
        }
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() || email.split('@')[0] },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          },
        });
        if (signUpErr) throw signUpErr;
        if (data.session) {
          await finalizeAuthenticatedSession(data.session);
          return;
        }
        setInfo(
          'Account created. Check your inbox to verify your email before signing in.',
        );
        return;
      }

      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInErr) throw signInErr;
      if (!data.session) {
        throw new Error(
          'Sign-in succeeded without an active session. Please verify your email or try again.',
        );
      }
      await finalizeAuthenticatedSession(data.session);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Authentication failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo(null);
    if (!configured) {
      setError(
        'Supabase URL / Publishable key are not configured in the environment.',
      );
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      if (oauthErr) throw oauthErr;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google OAuth sign-in is unavailable.',
      );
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
              <h1 className="text-lg font-bold tracking-tight">SalesFlow ERP</h1>
              <p className="text-xs text-[#a6a8c6]">
                Connected Business Operations &amp; CRM
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-6">
          {!configured && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>
                Missing <code>NEXT_PUBLIC_SUPABASE_URL</code> or{' '}
                <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>.
              </span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{info}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGoogleLogin()}
            disabled={busy || !configured}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#dfdef0] bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 transition hover:bg-lavender-50 disabled:opacity-50"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#e8e7f5]" />
            <span className="mx-3 shrink text-xs text-[#64657e]">
              or with email &amp; password
            </span>
            <div className="flex-grow border-t border-[#e8e7f5]" />
          </div>

          <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="login-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Full Name
                </label>
                <input
                  id="login-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full rounded-xl border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="login-email"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Work Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8a8ba6]" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full rounded-xl border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8a8ba6]" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !configured}
              className="w-full rounded-xl bg-lavender-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-lavender-700 disabled:opacity-50"
            >
              {busy
                ? 'Please wait...'
                : mode === 'signin'
                  ? 'Sign In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : 'Send Reset Email'}
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#64657e]">
            {mode !== 'signin' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setInfo(null);
                }}
                className="font-medium text-lavender-700 hover:underline"
              >
                Back to Sign In
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setInfo(null);
                }}
                className="font-medium text-lavender-700 hover:underline"
              >
                Create an account
              </button>
            )}

            {mode === 'signin' && (
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setError(null);
                  setInfo(null);
                }}
                className="hover:text-navy-900 hover:underline"
              >
                Forgot password?
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
