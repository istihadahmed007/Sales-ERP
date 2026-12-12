'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, MailX, XCircle } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api-client';

function UnsubscribeContent() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'loading' | 'confirm' | 'submitting' | 'done' | 'error'>('loading');
  const [companyName, setCompanyName] = useState('');
  const [maskedEmail, setMaskedEmail] = useState<string | null>(null);
  const [message, setMessage] = useState('Checking email preferences...');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage('Missing unsubscribe token.');
      return;
    }
    fetch(
      `${getApiBaseUrl()}/api/v1/public/unsubscribe?token=${encodeURIComponent(token)}`,
    )
      .then(async (res) => {
        if (!res.ok) throw new Error('Invalid or expired unsubscribe link.');
        const data = (await res.json()) as {
          valid?: boolean;
          alreadyUnsubscribed?: boolean;
          companyName?: string;
          maskedEmail?: string | null;
        };
        setCompanyName(data.companyName ?? 'SalesFlow ERP');
        setMaskedEmail(data.maskedEmail ?? null);
        if (data.alreadyUnsubscribed) {
          setStatus('done');
          setMessage(
            data.maskedEmail
              ? `${data.maskedEmail} is already unsubscribed from automated marketing and follow-up emails.`
              : 'You are already unsubscribed from automated marketing emails.',
          );
        } else {
          setStatus('confirm');
          setMessage(
            'Confirm below to unsubscribe from automated marketing and follow-up emails.',
          );
        }
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Request failed.');
      });
  }, [token]);

  const handleConfirmUnsubscribe = async () => {
    setStatus('submitting');
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/public/unsubscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) throw new Error('Unable to process unsubscribe request.');
      const data = (await res.json()) as { maskedEmail?: string | null };
      setStatus('done');
      setMessage(
        data.maskedEmail
          ? `${data.maskedEmail} has been unsubscribed from automated marketing and follow-up emails.`
          : 'You have been unsubscribed from automated marketing emails.',
      );
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Request failed.');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#e6e5f5] bg-white p-6 text-center shadow-lg">
        {status === 'done' ? (
          <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-600" />
        ) : status === 'error' ? (
          <XCircle className="mx-auto mb-3 h-10 w-10 text-rose-600" />
        ) : (
          <MailX className="mx-auto mb-3 h-10 w-10 text-lavender-600" />
        )}
        <h1 className="text-lg font-bold text-navy-900">Email Preferences</h1>
        {companyName && (
          <p className="mt-1 text-xs font-medium text-slate-500">
            {companyName}
            {maskedEmail ? ` • ${maskedEmail}` : ''}
          </p>
        )}
        <p className="mt-2 text-sm text-[#64657e]">{message}</p>

        {(status === 'confirm' || status === 'submitting') && (
          <button
            type="button"
            disabled={status === 'submitting'}
            onClick={() => void handleConfirmUnsubscribe()}
            className="mt-5 w-full rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-navy-800 disabled:opacity-50"
          >
            {status === 'submitting'
              ? 'Updating preferences...'
              : 'Confirm Unsubscribe'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4 text-sm text-[#64657e]">
          Loading preferences...
        </div>
      }
    >
      <UnsubscribeContent />
    </Suspense>
  );
}
