'use client';

import { useCallback, useEffect, useState } from 'react';
import type { HealthStatusResponse, WorkerPingResponse } from '@salesflow/shared-types';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Layers,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import {
  ApiClientError,
  fetchPlatformHealth,
  getApiBaseUrl,
  triggerWorkerPing,
} from '@/lib/api-client';
import { ThemeToggle } from './ThemeToggle';

const ROADMAP_PHASES = [
  { phase: 'Phase 0', title: 'Architecture, ER Diagram, API & Security Docs', status: 'Completed' },
  { phase: 'Phase 1', title: 'Next.js, NestJS, Prisma, Redis/BullMQ & Docker Foundation', status: 'In Progress' },
  { phase: 'Phase 2', title: 'Auth, Google OAuth, Multi-Company, Branches & RBAC', status: 'Pending' },
  { phase: 'Phase 3', title: 'CRM, Leads, Scoring, Pipelines & Customer 360', status: 'Pending' },
  { phase: 'Phase 4', title: 'Products, Warehouses, Stock Movements & Procurement', status: 'Pending' },
  { phase: 'Phase 5', title: 'Double-Entry Accounting, GL, AR/AP & Financial Reports', status: 'Pending' },
  { phase: 'Phase 6', title: 'Quotes, Sales Orders, Invoices, Returns & Commissions', status: 'Pending' },
  { phase: 'Phase 7', title: 'BullMQ Automation Engine, Email & WhatsApp Integrations', status: 'Pending' },
  { phase: 'Phase 8', title: 'Retail POS / E-Commerce & Travel Agency / Visa Extensions', status: 'Pending' },
  { phase: 'Phase 9', title: 'Provider-Independent AI Assistant & Approval Gate', status: 'Pending' },
  { phase: 'Phase 10', title: 'Native Kotlin + Jetpack Compose Offline-First Android App', status: 'Pending' },
  { phase: 'Phase 11–12', title: 'Security/Load Testing & Production CI/CD Deployment', status: 'Pending' },
];

export function FoundationConsole() {
  const [health, setHealth] = useState<HealthStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [workerResult, setWorkerResult] = useState<WorkerPingResponse | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [dispatching, setDispatching] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      const data = await fetchPlatformHealth();
      setHealth(data);
    } catch (err) {
      setHealth(null);
      setApiError(
        err instanceof Error
          ? err.message
          : 'Unable to reach NestJS backend API.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const handleDispatchWorker = async () => {
    setDispatching(true);
    setWorkerError(null);
    setWorkerResult(null);
    try {
      const res = await triggerWorkerPing();
      setWorkerResult(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setWorkerError(err.message);
      } else if (err instanceof Error) {
        setWorkerError(err.message);
      } else {
        setWorkerError('Failed to dispatch BullMQ worker ping.');
      }
    } finally {
      setDispatching(false);
    }
  };

  const apiBase = getApiBaseUrl();

  return (
    <div className="min-h-screen p-3 sm:p-6">
      <div className="mx-auto max-w-6xl overflow-hidden rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-lavender-600 text-sm font-bold text-white">
              SF
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                SalesFlow ERP
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Phase 1 Foundation Console • Real Backend Probes Only
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href={`${apiBase}/api/docs`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:border-lavender-500"
            >
              <span>OpenAPI Docs</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <ThemeToggle />
          </div>
        </header>

        <main className="space-y-6 p-6">
          {/* Live Infrastructure Readiness */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-[var(--text-primary)]">
                  Infrastructure &amp; Runtime Health
                </h1>
                <p className="text-sm text-[var(--text-secondary)]">
                  Live probes to NestJS (`{apiBase}/api/v1/health`), PostgreSQL,
                  and Redis/BullMQ. No mocked fallback responses.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void loadHealth()}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-lavender-500 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh Probes
                </button>
                <button
                  type="button"
                  onClick={() => void handleDispatchWorker()}
                  disabled={dispatching}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-lavender-700 disabled:opacity-50"
                >
                  <Activity className="h-3.5 w-3.5" />
                  {dispatching ? 'Queueing...' : 'Enqueue Worker Ping'}
                </button>
              </div>
            </div>

            {apiError && (
              <div className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50/90 p-4 text-sm text-rose-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-semibold">Backend API Unreachable</p>
                  <p className="mt-0.5 text-xs">
                    {apiError} — Start `apps/api` (`npm run dev:api`) and ensure
                    `.env` has `DATABASE_URL` and `REDIS_URL`.
                  </p>
                </div>
              </div>
            )}

            {workerError && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                <strong>Worker Dispatch Failed:</strong> {workerError}
              </div>
            )}

            {workerResult && (
              <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                <strong>BullMQ Job Enqueued:</strong> Queue `{workerResult.queue}`
                • Job ID `{workerResult.jobId}` at {workerResult.requestedAt}.
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase">
                    NestJS API
                  </span>
                  <Server className="h-4 w-4 text-lavender-600" />
                </div>
                <p className="mt-2 text-lg font-bold text-[var(--text-primary)]">
                  {loading ? 'Probing...' : health ? health.status.toUpperCase() : 'OFFLINE'}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {health
                    ? `Env: ${health.environment} • v${health.version}`
                    : 'Waiting for API response'}
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase">
                    PostgreSQL (Prisma)
                  </span>
                  <Database className="h-4 w-4 text-lavender-600" />
                </div>
                <p className="mt-2 text-lg font-bold text-[var(--text-primary)]">
                  {health
                    ? health.dependencies.postgres.status.toUpperCase()
                    : 'UNKNOWN'}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {health
                    ? `${health.dependencies.postgres.detail}${
                        health.dependencies.postgres.latencyMs !== null
                          ? ` (${health.dependencies.postgres.latencyMs}ms)`
                          : ''
                      }`
                    : 'Probed via SELECT 1'}
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase">
                    Redis &amp; BullMQ
                  </span>
                  <ShieldCheck className="h-4 w-4 text-lavender-600" />
                </div>
                <p className="mt-2 text-lg font-bold text-[var(--text-primary)]">
                  {health
                    ? health.dependencies.redis.status.toUpperCase()
                    : 'UNKNOWN'}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {health
                    ? `${health.dependencies.redis.detail}${
                        health.dependencies.redis.latencyMs !== null
                          ? ` (${health.dependencies.redis.latencyMs}ms)`
                          : ''
                      }`
                    : 'Probed via Redis PING'}
                </p>
              </div>
            </div>
          </section>

          {/* Sequential Phase Roadmap Status */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-5">
            <div className="mb-4 flex items-center gap-2">
              <Layers className="h-4 w-4 text-lavender-600" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                SalesFlow ERP Sequential Implementation Roadmap
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {ROADMAP_PHASES.map((item) => (
                <div
                  key={item.phase}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                >
                  <div>
                    <p className="text-xs font-bold text-lavender-600">
                      {item.phase}
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-[var(--text-primary)]">
                      {item.title}
                    </p>
                  </div>
                  {item.status === 'Completed' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <span className="shrink-0 rounded-full bg-lavender-50 px-2 py-0.5 text-[10px] font-semibold text-lavender-700">
                      {item.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
