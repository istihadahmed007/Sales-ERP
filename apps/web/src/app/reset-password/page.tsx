'use client';

import { ResetPasswordSchema } from '@salesflow/contracts';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useState } from 'react';
import { postPublicAuthJson } from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';
import { PasswordInput } from '@/components/auth/password-input';

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const initialToken = searchParams?.get('token')?.trim() ?? '';

  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (newPassword !== confirmPassword) {
      setFeedback({ kind: 'err', text: 'New password and confirmation do not match.' });
      return;
    }

    const parsed = ResetPasswordSchema.safeParse({ token, newPassword });
    if (!parsed.success) {
      setFeedback({
        kind: 'err',
        text: parsed.error.issues.map((i) => i.message).join('; '),
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await postPublicAuthJson(
        '/api/auth/reset-password',
        parsed.data,
        'Unable to reset password',
      );
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message });
        return;
      }

      setNewPassword('');
      setConfirmPassword('');
      setCompleted(true);
      setFeedback({
        kind: 'ok',
        text: 'Your password has been updated and all prior sessions were revoked.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      variant="user"
      title="Set a new password"
      subtitle="Choose a strong password for your SalesFlow ERP account. Active sessions will be signed out."
      topRightLink={{ href: '/login', label: 'Back to sign in' }}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Link href="/login" className="font-medium text-teal-700 hover:text-teal-800">
            Return to sign in
          </Link>
          <Link href="/forgot-password" className="text-slate-600 hover:text-slate-900">
            Request new token
          </Link>
        </div>
      }
    >
      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          aria-live={feedback.kind === 'err' ? 'assertive' : 'polite'}
          className={`mb-5 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${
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

      {completed ? (
        <Link
          href="/login?reason=reset"
          className="flex h-11 w-full items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
        >
          Sign in with new password
        </Link>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reset-token" className="block text-sm font-medium text-slate-700">
              Reset token
            </label>
            <input
              id="reset-token"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste password reset token"
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
            />
          </div>

          <PasswordInput
            id="new-password"
            label="New password"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            placeholder="Minimum 10 characters with mixed case, digit, and symbol"
            hint="Use 10–128 characters including uppercase, lowercase, number, and symbol."
          />

          <PasswordInput
            id="confirm-password"
            label="Confirm new password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            placeholder="Re-enter your new password"
          />

          <button
            type="submit"
            disabled={submitting}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? 'Updating password...' : 'Update password'}</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading password reset...
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
