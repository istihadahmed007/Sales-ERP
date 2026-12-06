'use client';

import { Loader2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface GoogleSignInButtonProps {
  from: '/login' | '/admin/login' | '/';
  nextPath?: string;
  disabled?: boolean;
}

export function GoogleSignInButton({
  from,
  nextPath = from === '/admin/login' ? '/admin' : '/',
  disabled = false,
}: GoogleSignInButtonProps) {
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    const handlePageShow = () => setNavigating(false);
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const params = new URLSearchParams();
  params.set('from', from);
  if (nextPath) {
    params.set('next', nextPath);
  }
  const href = `/api/auth/google?${params.toString()}`;

  return (
    <a
      href={href}
      aria-disabled={disabled || navigating}
      onClick={(e) => {
        if (disabled || navigating) {
          e.preventDefault();
          return;
        }
        setNavigating(true);
      }}
      className={`flex h-11 w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none ${
        disabled || navigating
          ? 'pointer-events-none opacity-60'
          : 'hover:border-slate-400 hover:bg-slate-50'
      }`}
    >
      {navigating ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin text-slate-600" />
          <span>Redirecting to Google...</span>
        </>
      ) : (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-4.5 w-4.5 shrink-0"
          >
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.73-2.47 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.02v3.14C3.03 21.15 7.21 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.03 14.02c-.25-.73-.39-1.52-.39-2.32s.14-1.59.39-2.32V6.24H1.02A11.98 11.98 0 0 0 0 11.7c0 1.94.46 3.77 1.02 5.46l4.01-3.14z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.03 2.85 1.02 6.24l4.01 3.14C6.01 6.94 8.76 4.75 12 4.75z"
            />
          </svg>
          <span>Continue with Google</span>
        </>
      )}
    </a>
  );
}
