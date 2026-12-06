'use client';

import { ArrowRight, FlaskConical, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface DemoStatusPayload {
  enabled: boolean;
  environment: string;
  apiReachable?: boolean;
}

export function DemoLoginPanel({
  variant,
  disabled = false,
  onSelectDemoAccount,
}: {
  variant: 'workspace' | 'admin';
  disabled?: boolean;
  onSelectDemoAccount: (accountType: 'WORKSPACE_ADMIN' | 'PLATFORM_ADMIN') => Promise<void>;
}) {
  const [status, setStatus] = useState<DemoStatusPayload | null>(null);
  const [loadingAccount, setLoadingAccount] = useState<'WORKSPACE_ADMIN' | 'PLATFORM_ADMIN' | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/auth/demo/status', { cache: 'no-store' })
      .then((res) => res.json().catch(() => null))
      .then((json: { success?: boolean; data?: DemoStatusPayload } | null) => {
        if (cancelled) return;
        if (json?.success && json.data?.enabled) {
          setStatus(json.data);
        } else {
          setStatus(null);
        }
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status?.enabled) {
    return null;
  }

  const busy = disabled || loadingAccount !== null;

  async function handleClick(accountType: 'WORKSPACE_ADMIN' | 'PLATFORM_ADMIN') {
    setLoadingAccount(accountType);
    try {
      await onSelectDemoAccount(accountType);
    } finally {
      setLoadingAccount(null);
    }
  }

  const envLabel =
    status.environment === 'vercel-preview'
      ? 'Vercel Preview'
      : status.environment === 'test'
        ? 'Preview Test'
        : 'Local Development';

  return (
    <div
      data-testid="demo-login-panel"
      className="mb-5 rounded-xl border border-teal-600/30 bg-gradient-to-br from-teal-50/90 via-white to-amber-50/70 p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-700 text-white">
            <FlaskConical className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold tracking-tight text-slate-900">
            Instant Demo Preview
          </span>
        </div>
        <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 uppercase">
          {envLabel} · Sandbox
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-slate-600">
        {variant === 'admin'
          ? 'Preview the /admin Super Admin Console immediately with a dedicated Demo Platform Operator account scoped strictly to demo data.'
          : 'Explore the full SalesFlow ERP suite immediately with isolated sample customers, inventory, invoices, GL reports, retail POS, travel, and workflows — no verification or OAuth required.'}
      </p>

      {variant === 'workspace' ? (
        <div className="mt-3 space-y-2">
          <button
            type="button"
            data-testid="continue-as-demo-user-btn"
            disabled={busy}
            onClick={() => void handleClick('WORKSPACE_ADMIN')}
            className="flex h-11 w-full items-center justify-between rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 focus:ring-2 focus:ring-teal-700/30 focus:outline-none disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              {loadingAccount === 'WORKSPACE_ADMIN' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>Continue as Demo User</span>
            </span>
            <span className="flex items-center gap-1 text-xs font-medium text-teal-100">
              <span>Workspace Admin</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </button>

          <button
            type="button"
            data-testid="continue-as-demo-superadmin-link-btn"
            disabled={busy}
            onClick={() => void handleClick('PLATFORM_ADMIN')}
            className="flex h-9 w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              {loadingAccount === 'PLATFORM_ADMIN' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
              )}
              <span>Preview Platform Super Admin (/admin)</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500">demo-superadmin [DEMO]</span>
          </button>
        </div>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            data-testid="continue-as-demo-superadmin-btn"
            disabled={busy}
            onClick={() => void handleClick('PLATFORM_ADMIN')}
            className="flex h-11 w-full items-center justify-between rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 focus:ring-2 focus:ring-teal-700/30 focus:outline-none disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              {loadingAccount === 'PLATFORM_ADMIN' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              <span>Continue as Demo Platform Super Admin</span>
            </span>
            <ArrowRight className="h-4 w-4 text-teal-100" />
          </button>
        </div>
      )}

      <p className="mt-2.5 text-[11px] text-slate-500">
        {variant === 'admin'
          ? 'Account: demo-superadmin@demo.salesflow.dev · Scoped to [DEMO] records only.'
          : 'Demo User: demo-admin@demo.salesflow.dev (OWNER) · Resettable sandbox data.'}
      </p>
    </div>
  );
}
