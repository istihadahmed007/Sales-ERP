'use client';

import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { ResourceLoadFailure } from '@/lib/resource-loader';

interface WorkspaceErrorBannerProps {
  title?: string;
  errors: ResourceLoadFailure[];
  onRetry?: () => void;
  retrying?: boolean;
}

export function WorkspaceErrorBanner({
  title = 'Some data could not be loaded from the API',
  errors,
  onRetry,
  retrying = false,
}: WorkspaceErrorBannerProps) {
  if (errors.length === 0) {
    return null;
  }

  const hasAuthFailure = errors.some((e) => e.kind === 'auth');

  return (
    <div
      role="alert"
      className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
        <div className="space-y-1">
          <p className="font-semibold">
            {hasAuthFailure ? 'Authentication required or session expired' : title}
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-rose-800">
            {errors.slice(0, 6).map((err, idx) => (
              <li key={`${err.resource}-${idx}`}>
                <span className="font-medium">{err.label}:</span> {err.message}
              </li>
            ))}
            {errors.length > 6 && (
              <li>...and {errors.length - 6} additional resource failure(s).</li>
            )}
          </ul>
        </div>
      </div>

      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-medium text-rose-900 hover:bg-rose-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
          <span>{retrying ? 'Retrying...' : 'Retry'}</span>
        </button>
      )}
    </div>
  );
}

interface ModuleVerificationFailedCardProps {
  moduleName: string;
  error: ResourceLoadFailure;
  onRetry: () => void;
  retrying?: boolean;
}

export function ModuleVerificationFailedCard({
  moduleName,
  error,
  onRetry,
  retrying = false,
}: ModuleVerificationFailedCardProps) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-300 bg-rose-50 p-6 text-rose-900"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
        <div>
          <h3 className="text-sm font-semibold">
            Unable to verify {moduleName} module entitlement
          </h3>
          <p className="mt-1 text-xs text-rose-800">
            Access to this module is withheld (fail-closed) until module status can be verified:
            {' '}
            <span className="font-medium">{error.message}</span>
          </p>
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
            <span>{retrying ? 'Retrying...' : 'Retry Module Verification'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
