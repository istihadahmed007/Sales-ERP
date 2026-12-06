'use client';

import { LoginSchema, RegisterSchema, ResendVerificationSchema } from '@salesflow/contracts';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  normalizeUserNextPath,
  postPublicAuthJson,
  resolveAuthErrorMessage,
  resolveAuthNoticeMessage,
} from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';
import { DemoLoginPanel } from '@/components/auth/demo-login-panel';
import { GoogleSignInButton } from '@/components/auth/google-signin-button';
import { PasswordInput } from '@/components/auth/password-input';
import { configureSessionBridge, WebSessionManager } from '@/lib/web-session';

type AuthMode = 'login' | 'register' | 'verify';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = normalizeUserNextPath(searchParams?.get('next'));
  const managerRef = useRef<WebSessionManager | null>(null);

  const initialModeParam = searchParams?.get('mode');
  const [authMode, setAuthMode] = useState<AuthMode>(() =>
    initialModeParam === 'register' || initialModeParam === 'verify' ? initialModeParam : 'login',
  );
  const [checkingSession, setCheckingSession] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);

  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(() => {
    const authErr = resolveAuthErrorMessage(searchParams?.get('auth_error'));
    if (authErr) return { kind: 'err', text: authErr };
    const notice = resolveAuthNoticeMessage(searchParams?.get('reason'));
    if (notice) return { kind: 'ok', text: notice };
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
      .then((restored) => {
        if (cancelled) return;
        if (restored) {
          router.replace(nextPath);
          return;
        }
        const refreshErr = manager.getLastRefreshError();
        if (refreshErr) {
          setFeedback((prev) => prev ?? { kind: 'err', text: refreshErr });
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

  function switchMode(mode: AuthMode) {
    setAuthMode(mode);
    setFeedback(null);
  }

  async function handleResendVerification() {
    setFeedback(null);
    const parsed = ResendVerificationSchema.safeParse({ email });
    if (!parsed.success) {
      setFeedback({
        kind: 'err',
        text: 'Enter the email address for your account to resend verification instructions.',
      });
      return;
    }

    setResendingVerification(true);
    try {
      const result = await postPublicAuthJson(
        '/api/auth/resend-verification',
        parsed.data,
        'Unable to resend verification email',
      );
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: 'If the account is pending verification, a new verification email has been queued.',
      });
    } finally {
      setResendingVerification(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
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

        const registerResult = await postPublicAuthJson(
          '/api/auth/register',
          parsed.data,
          'Registration failed',
        );
        if (!registerResult.ok) {
          setFeedback({ kind: 'err', text: registerResult.message });
          return;
        }

        setPassword('');
        setAuthMode('verify');
        setFeedback({
          kind: 'ok',
          text: 'Account created. Verify your email address with the link or token sent to your inbox before signing in.',
        });
        return;
      }

      if (authMode === 'verify') {
        const token = verificationToken.trim();
        if (!token) {
          setFeedback({ kind: 'err', text: 'Enter your email verification token.' });
          return;
        }
        const verifyResult = await postPublicAuthJson(
          '/api/auth/verify-email',
          { token },
          'Verification failed',
        );
        if (!verifyResult.ok) {
          setFeedback({ kind: 'err', text: verifyResult.message });
          return;
        }

        setVerificationToken('');
        setAuthMode('login');
        setFeedback({
          kind: 'ok',
          text: 'Your email address has been verified. You can sign in now.',
        });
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

      const manager = managerRef.current ?? new WebSessionManager();
      managerRef.current = manager;
      configureSessionBridge(manager);

      const loginResult = await manager.login({
        email: parsed.data.email,
        password: parsed.data.password,
        deviceType: 'WEB',
      });

      if (!loginResult.ok) {
        setFeedback({ kind: 'err', text: loginResult.message });
        return;
      }

      setPassword('');
      router.replace(nextPath);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text:
          err instanceof Error && err.message
            ? `Unable to reach authentication service: ${err.message}`
            : 'Unable to reach authentication service.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoLogin(accountType: 'WORKSPACE_ADMIN' | 'PLATFORM_ADMIN') {
    setFeedback(null);
    const manager = managerRef.current ?? new WebSessionManager();
    managerRef.current = manager;
    configureSessionBridge(manager);

    setSubmitting(true);
    try {
      const result = await manager.demoLogin({
        accountType,
        deviceType: 'WEB',
      });
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message });
        return;
      }
      setPassword('');
      router.replace(accountType === 'PLATFORM_ADMIN' ? '/admin' : nextPath);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text:
          err instanceof Error && err.message
            ? `Unable to start demo session: ${err.message}`
            : 'Unable to start demo session.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const title =
    authMode === 'login'
      ? 'Sign in to your workspace'
      : authMode === 'register'
        ? 'Create your SalesFlow account'
        : 'Verify your email address';
  const subtitle =
    authMode === 'login'
      ? 'Enter your work credentials or continue with your Google account.'
      : authMode === 'register'
        ? 'Provision a new workspace user account. Email verification is required.'
        : 'Paste the verification token from your email or request a fresh link.';

  if (checkingSession) {
    return (
      <AuthShell
        variant="user"
        title="Sign in to your workspace"
        subtitle="Checking for an active session..."
        topRightLink={{ href: '/admin/login', label: 'Platform Admin' }}
      >
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
          <span>Restoring authenticated session...</span>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      variant="user"
      title={title}
      subtitle={subtitle}
      topRightLink={{ href: '/admin/login', label: 'Platform Admin' }}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Platform administrator?{' '}
            <Link href="/admin/login" className="font-medium text-teal-700 hover:text-teal-800">
              Sign in at Admin Console
            </Link>
          </span>
          <div className="flex items-center gap-3">
            <Link
              href={`/emergency-access?from=/login${nextPath !== '/' ? `&next=${encodeURIComponent(nextPath)}` : ''}`}
              className="text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-700"
            >
              Emergency access
            </Link>
            <Link href="/forgot-password" className="text-slate-600 hover:text-slate-900">
              Reset password
            </Link>
          </div>
        </div>
      }
    >
      <div
        role="tablist"
        aria-label="Authentication mode"
        className="grid grid-cols-3 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium"
      >
        <button
          type="button"
          role="tab"
          aria-selected={authMode === 'login'}
          onClick={() => switchMode('login')}
          className={`rounded-md px-3 py-2 transition-colors ${
            authMode === 'login'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={authMode === 'register'}
          onClick={() => switchMode('register')}
          className={`rounded-md px-3 py-2 transition-colors ${
            authMode === 'register'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Create account
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={authMode === 'verify'}
          onClick={() => switchMode('verify')}
          className={`rounded-md px-3 py-2 transition-colors ${
            authMode === 'verify'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Verify email
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          aria-live={feedback.kind === 'err' ? 'assertive' : 'polite'}
          className={`mt-5 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${
            feedback.kind === 'err'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {feedback.kind === 'err' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {authMode === 'login' && (
        <div className="mt-5 space-y-4">
          <DemoLoginPanel
            variant="workspace"
            disabled={submitting}
            onSelectDemoAccount={handleDemoLogin}
          />

          <GoogleSignInButton from="/login" nextPath={nextPath} disabled={submitting} />

          <div className="relative flex items-center py-1">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="px-3 text-xs text-slate-500">or continue with email</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className={authMode === 'login' ? 'space-y-4' : 'mt-5 space-y-4'}>
        {authMode === 'verify' ? (
          <>
            <div>
              <label htmlFor="verify-token" className="block text-sm font-medium text-slate-700">
                Verification token
              </label>
              <input
                id="verify-token"
                type="text"
                required
                value={verificationToken}
                onChange={(e) => setVerificationToken(e.target.value)}
                placeholder="Paste the token from your verification email"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="resend-email" className="block text-sm font-medium text-slate-700">
                Account email (for resending link)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="resend-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={resendingVerification || submitting}
                  className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                >
                  {resendingVerification ? 'Sending...' : 'Resend link'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {authMode === 'register' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="first-name" className="block text-sm font-medium text-slate-700">
                    First name
                  </label>
                  <input
                    id="first-name"
                    type="text"
                    autoComplete="given-name"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Amina"
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="last-name" className="block text-sm font-medium text-slate-700">
                    Last name
                  </label>
                  <input
                    id="last-name"
                    type="text"
                    autoComplete="family-name"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Rahman"
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="work-email" className="block text-sm font-medium text-slate-700">
                Work email
              </label>
              <input
                id="work-email"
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
              id="user-password"
              label="Password"
              value={password}
              onChange={setPassword}
              autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
              placeholder={
                authMode === 'register'
                  ? 'Minimum 10 characters with mixed case, digit, and symbol'
                  : 'Enter your password'
              }
              hint={
                authMode === 'register'
                  ? 'Use 10–128 characters including uppercase, lowercase, number, and symbol.'
                  : undefined
              }
              labelRight={
                authMode === 'login' ? (
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-teal-700 hover:text-teal-800"
                  >
                    Forgot password?
                  </Link>
                ) : undefined
              }
            />
          </>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus:ring-2 focus:ring-slate-900/20 focus:outline-none disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>
            {submitting
              ? 'Please wait...'
              : authMode === 'login'
                ? 'Sign in'
                : authMode === 'register'
                  ? 'Create account'
                  : 'Verify email'}
          </span>
        </button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading sign-in...
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
