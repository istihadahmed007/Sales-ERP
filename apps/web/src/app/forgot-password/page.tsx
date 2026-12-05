'use client';

import { ForgotPasswordSchema } from '@salesflow/contracts';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import { postPublicAuthJson } from '@/components/auth/auth-feedback';
import { AuthShell } from '@/components/auth/auth-shell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const parsed = ForgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setFeedback({ kind: 'err', text: 'Enter a valid email address.' });
      return;
    }

    setSubmitting(true);
    try {
      const result = await postPublicAuthJson(
        '/api/auth/forgot-password',
        parsed.data,
        'Unable to request password reset',
      );
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: 'If an eligible account exists for that address, password reset instructions have been sent.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      variant="user"
      title="Reset your password"
      subtitle="Enter your work email and we will send a single-use password reset link."
      topRightLink={{ href: '/login', label: 'Back to sign in' }}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Link href="/login" className="font-medium text-teal-700 hover:text-teal-800">
            Return to sign in
          </Link>
          <Link href="/reset-password" className="text-slate-600 hover:text-slate-900">
            Already have a reset token?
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="forgot-email" className="block text-sm font-medium text-slate-700">
            Work email
          </label>
          <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{submitting ? 'Sending instructions...' : 'Send reset instructions'}</span>
        </button>
      </form>
    </AuthShell>
  );
}
