'use client';

import { Layers, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import React from 'react';

interface AuthShellProps {
  variant?: 'user' | 'admin';
  title: string;
  subtitle: string;
  topRightLink?: { href: string; label: string };
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function AuthShell({
  variant = 'user',
  title,
  subtitle,
  topRightLink,
  footer,
  children,
}: AuthShellProps) {
  const isAdmin = variant === 'admin';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
        <header className="flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5 text-slate-900">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                isAdmin ? 'bg-slate-900 text-teal-400' : 'bg-teal-700 text-white'
              }`}
            >
              {isAdmin ? (
                <ShieldCheck className="h-4.5 w-4.5" strokeWidth={1.75} />
              ) : (
                <Layers className="h-4.5 w-4.5" strokeWidth={1.75} />
              )}
            </span>
            <span className="flex flex-col">
              <span className="text-sm font-semibold tracking-tight text-slate-900">
                SalesFlow ERP
              </span>
              <span className="text-xs text-slate-500">
                {isAdmin ? 'Platform administration' : 'Enterprise operations suite'}
              </span>
            </span>
          </Link>

          {topRightLink && (
            <Link
              href={topRightLink.href}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              {topRightLink.label}
            </Link>
          )}
        </header>

        <main className="my-8 flex flex-1 items-center justify-center">
          <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-[340px_minmax(0,1fr)]">
            <aside className="hidden flex-col justify-between border-r border-slate-800 bg-slate-900 p-8 text-slate-100 lg:flex">
              <div className="space-y-6">
                <div className="inline-flex items-center gap-2 rounded-md border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-teal-300">
                  {isAdmin ? 'Control plane access' : 'Workspace identity'}
                </div>

                <div className="space-y-2.5">
                  <h2 className="text-xl font-medium tracking-tight text-white">
                    {isAdmin
                      ? 'Platform governance and tenant oversight'
                      : 'Unified access across sales, finance, and inventory'}
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-300">
                    {isAdmin
                      ? 'Sign in with a verified platform operator account to inspect tenant health, module entitlements, and security telemetry.'
                      : 'Authenticate once to manage organizations, branches, CRM pipelines, stock operations, and ledger workflows.'}
                  </p>
                </div>
              </div>

              <dl className="space-y-3 border-t border-slate-800 pt-6 text-xs text-slate-300">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-400">Session model</dt>
                  <dd className="text-right font-medium text-slate-100">
                    HttpOnly cookie rotation
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-400">Isolation</dt>
                  <dd className="text-right font-medium text-slate-100">
                    Scoped RBAC + PostgreSQL RLS
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-400">Federation</dt>
                  <dd className="text-right font-medium text-slate-100">
                    Google OIDC with PKCE
                  </dd>
                </div>
              </dl>
            </aside>

            <section className="p-6 sm:p-8 lg:p-10">
              <div className="space-y-1.5">
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
                <p className="text-sm text-slate-600">{subtitle}</p>
              </div>

              <div className="mt-6">{children}</div>

              {footer && (
                <div className="mt-6 border-t border-slate-200 pt-5 text-xs text-slate-600">
                  {footer}
                </div>
              )}
            </section>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>SalesFlow ERP</span>
          <span>Encrypted session transport and CSRF-protected authentication</span>
        </footer>
      </div>
    </div>
  );
}
