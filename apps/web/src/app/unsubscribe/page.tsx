'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, XCircle } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api-client';

function UnsubscribeContent() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading');
  const [message, setMessage] = useState('Updating email preferences...');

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
        const data = (await res.json()) as { email?: string };
        setStatus('done');
        setMessage(
          data.email
            ? `${data.email} has been unsubscribed from automated marketing and follow-up emails.`
            : 'You have been unsubscribed from automated marketing emails.',
        );
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Request failed.');
      });
  }, [token]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eceef9] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#e6e5f5] bg-white p-6 text-center shadow-lg">
        {status === 'done' ? (
          <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-600" />
        ) : status === 'error' ? (
          <XCircle className="mx-auto mb-3 h-10 w-10 text-rose-600" />
        ) : null}
        <h1 className="text-lg font-bold text-navy-900">Email Preferences</h1>
        <p className="mt-2 text-sm text-[#64657e]">{message}</p>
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
