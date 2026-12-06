'use client';

import { FlaskConical, Loader2, RotateCcw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import React from 'react';

export function DemoModeBanner({
  variant,
  userEmail,
  userDisplayName,
  tenantLabel,
  resetting = false,
  resetMessage,
  onResetDemo,
}: {
  variant: 'workspace' | 'admin';
  userEmail: string;
  userDisplayName: string;
  tenantLabel?: string;
  resetting?: boolean;
  resetMessage?: string | null;
  onResetDemo?: () => void;
}) {
  return (
    <div
      data-testid="demo-mode-banner"
      role="region"
      aria-label="Demo preview mode banner"
      className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 via-amber-50/80 to-teal-50/70 px-4 py-3 text-slate-900 shadow-xs"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-800">
            <FlaskConical className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                DEMO MODE
              </span>
              <span className="inline-flex items-center rounded-md border border-teal-700/30 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                Isolated Preview Data
              </span>
              <span className="text-xs font-semibold text-slate-900">
                {userDisplayName}
              </span>
              <span className="font-mono text-[11px] text-slate-600">({userEmail})</span>
            </div>
            <p className="text-xs text-slate-700">
              {variant === 'admin'
                ? 'Demo Platform Super Admin preview is strictly scoped to isolated demo records. Real business tenants and production data are hidden and cannot be modified.'
                : `${tenantLabel ? `Active sandbox: ${tenantLabel}. ` : ''}Changes remain isolated from real business records and can be reset anytime.`}
            </p>
            {resetMessage && (
              <p className="text-xs font-medium text-emerald-800">{resetMessage}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {variant === 'workspace' ? (
            <Link
              href="/admin/login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
              <span>Preview /admin Console</span>
            </Link>
          ) : (
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span>Workspace Preview</span>
            </Link>
          )}

          {onResetDemo && (
            <button
              type="button"
              data-testid="reset-demo-data-btn"
              onClick={onResetDemo}
              disabled={resetting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              {resetting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              <span>{resetting ? 'Resetting demo...' : 'Reset Demo Data'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
