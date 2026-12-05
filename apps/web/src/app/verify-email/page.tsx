'use client';

import { ResendVerificationSchema } from '@salesflow/contracts';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { postPublicAuthJson } from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';

const verificationInFlight = new Map<string, Promise<{ ok: boolean; message: string }>>();

function verifyOnce(token: string): Promise<{ ok: boolean; message: string }> {
  const existing = verificationInFlight.get(token);
  if (existing) return existing;

  const promise = postPublicAuthJson(
    '/api/auth/verify-email',
    { token },
    'Email verification failed',
  ).then((res) =>
    res.ok
      ? { ok: true, message: 'Your email address has been verified. You can sign in now.' }
      : { ok: false, message: res.message },
  );

  verificationInFlight.set(token, promise);
  return promise;
}

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const tokenParam = searchParams?.get('token')?.trim() ?? '';

  const [token, setToken] = useState(tokenParam);
  const [resendEmail, setResendEmail] = useState('');
  const [submitting, setSubmitting] = useState(Boolean(tokenParam));
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!tokenParam) return;
    let cancelled = false;
    void verifyOnce(tokenParam)
      .then((res) => {
        if (cancelled) return;
        setVerified(res.ok);
        setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
      })
      .finally(() => {
        if (!cancelled) setSubmitting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tokenParam]);

  async function handleManualVerify(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const trimmed = token.trim();
    if (!trimmed) {
      setFeedback({ kind: 'err', text: 'Enter the verification token from your email.' });
      return;
    }

    setSubmitting(true);
    try {
      const result = await postPublicAuthJson(
        '/api/auth/verify-email',
        { token: trimmed },
        'Email verification failed',
      );
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message });
        return;
      }
      setVerified(true);
      setFeedback({
        kind: 'ok',
        text: 'Your email address has been verified. You can sign in now.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const parsed = ResendVerificationSchema.safeParse({ email: resendEmail });
    if (!parsed.success) {
      setFeedback({ kind: 'err', text: 'Enter a valid email address.' });
      return;
    }

    setResending(true);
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
        text: 'If the account exists and is pending verification, a new email has been queued.',
      });
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthShell
      variant="user"
      title="Email verification"
      subtitle="Confirm your email address to activate your SalesFlow ERP account."
      topRightLink={{ href: '/login', label: 'Back to sign in' }}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Link href="/login" className="font-medium text-teal-700 hover:text-teal-800">
            Return to sign in
          </Link>
          <Link href="/forgot-password" className="text-slate-600 hover:text-slate-900">
            Forgot password?
          </Link>
        </div>
      }
    >
      {submitting && !feedback && (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
          <span>Verifying your email token...</span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          aria-live={feedback.kind === 'err' ? 'assertive' : 'polite'}
          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${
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

      {verified ? (
        <div className="mt-5">
          <Link
            href="/login?reason=verified"
            className="flex h-11 w-full items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
          >
            Continue to sign in
          </Link>
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          <form onSubmit={handleManualVerify} className="space-y-4">
            <div>
              <label htmlFor="token-input" className="block text-sm font-medium text-slate-700">
                Verification token
              </label>
              <input
                id="token-input"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste verification token"
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{submitting ? 'Verifying...' : 'Verify email address'}</span>
            </button>
          </form>

          <form onSubmit={handleResend} className="space-y-3 border-t border-slate-200 pt-5">
            <label htmlFor="resend-address" className="block text-sm font-medium text-slate-700">
              Need a new verification link?
            </label>
            <div className="flex gap-2">
              <input
                id="resend-address"
                type="email"
                required
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="name@company.com"
                className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
              />
              <button
                type="submit"
                disabled={resending}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {resending ? 'Sending...' : 'Resend link'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading email verification...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
