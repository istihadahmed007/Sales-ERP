'use client';

import { Activity, Cpu, Database, RefreshCw, Send, Settings, ShieldCheck } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { useAdminAuth } from './admin-auth-context';
import { AdminShell } from './admin-shell';
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminKpiCard,
  AdminLoadingState,
  AdminStatusBadge,
  formatDateTime,
  formatNumber,
} from './admin-ui';
import {
  enqueueSystemDiagnosticPing,
  fetchPlatformGlobalSettings,
  fetchPlatformSystemMonitoring,
  type PlatformGlobalSettingsData,
  type PlatformSystemMonitoringData,
} from '@/lib/platform-admin-client';

export function AdminSystemWorkspace() {
  const { session } = useAdminAuth();
  const searchParams = useSearchParams();
  const activeSection = searchParams?.get('section') || 'monitoring';
  const accessToken = session?.accessToken || '';

  const [loading, setLoading] = useState(true);
  const [pinging, setPinging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pingResult, setPingResult] = useState<string | null>(null);

  const [monitoringData, setMonitoringData] = useState<PlatformSystemMonitoringData | null>(null);
  const [settingsData, setSettingsData] = useState<PlatformGlobalSettingsData | null>(null);

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    try {
      if (activeSection === 'settings') {
        const res = await fetchPlatformGlobalSettings(accessToken);
        setErrorMsg(null);
        setSettingsData(res);
      } else {
        const res = await fetchPlatformSystemMonitoring(accessToken);
        setErrorMsg(null);
        setMonitoringData(res);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load system telemetry');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeSection]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function handleQueuePing() {
    setPinging(true);
    setPingResult(null);
    setErrorMsg(null);
    try {
      const data = await enqueueSystemDiagnosticPing(accessToken, 'super-admin-health-ping');
      setPingResult(`Diagnostic BullMQ ping enqueued cleanly (jobId=${data?.jobId ?? 'ok'}).`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Diagnostic queue ping failed');
    } finally {
      setPinging(false);
    }
  }

  const headerMeta =
    activeSection === 'settings'
      ? {
          title: 'Global Platform Settings',
          subtitle: 'Sanitized runtime security, session TTLs, CORS, and AI gateway posture (secrets redacted)',
        }
      : {
          title: 'System Monitoring & Dependencies',
          subtitle: 'PostgreSQL/Redis health probes, BullMQ queue telemetry, HTTP latencies, and recent errors',
        };

  return (
    <AdminShell
      title={headerMeta.title}
      subtitle={headerMeta.subtitle}
      actions={
        <div className="flex items-center gap-2">
          {activeSection !== 'settings' && (
            <button
              type="button"
              disabled={pinging}
              onClick={() => void handleQueuePing()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{pinging ? 'Pinging...' : 'Enqueue Queue Ping'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      {errorMsg && (
        <div className="mb-4">
          <AdminErrorBanner message={errorMsg} onRetry={() => void loadData()} />
        </div>
      )}
      {pingResult && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {pingResult}
        </div>
      )}

      {loading ? (
        <AdminLoadingState />
      ) : activeSection === 'settings' && settingsData ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <span>Security & Authentication Posture</span>
            </h2>
            <dl className="mt-4 divide-y divide-slate-100 text-xs">
              <div className="flex items-center justify-between py-2">
                <dt className="text-slate-500">PostgreSQL Row-Level Security (RLS)</dt>
                <dd><AdminStatusBadge value={settingsData.security.rlsEnabled ? 'ENABLED' : 'DISABLED'} /></dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-slate-500">Secure Cookie Enforcement</dt>
                <dd><AdminStatusBadge value={settingsData.security.cookieSecure ? 'ENABLED' : 'DISABLED'} /></dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-slate-500">OpenAPI / Swagger Exposure</dt>
                <dd><AdminStatusBadge value={settingsData.security.swaggerEnabled ? 'TRUE' : 'DISABLED'} /></dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-slate-500">Access / Refresh Token TTL</dt>
                <dd className="font-mono text-slate-800">
                  {settingsData.security.jwtAccessTtlSeconds}s / {settingsData.security.jwtRefreshTtlSeconds}s
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-slate-500">Brute-Force Lockout Policy</dt>
                <dd className="font-mono text-slate-800">
                  {settingsData.security.maxFailedLogins} failures → {settingsData.security.lockoutMinutes}m lock
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-slate-500">Google OAuth Configured</dt>
                <dd className="font-mono text-slate-800">
                  {settingsData.security.googleOAuthConfigured ? 'Yes' : 'No'}
                </dd>
              </div>
              <div className="py-2">
                <dt className="text-slate-500">Allowed CORS Origins</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {settingsData.security.corsOrigins.map((origin) => (
                    <span
                      key={origin}
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                    >
                      {origin}
                    </span>
                  ))}
                </dd>
              </div>
            </dl>
          </section>

          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Settings className="h-4 w-4 text-slate-600" />
                <span>Application & Runtime Flags</span>
              </h2>
              <dl className="mt-4 divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Service Name & Version</dt>
                  <dd className="font-mono text-slate-900">
                    {settingsData.application.name} v{settingsData.application.version}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Environment</dt>
                  <dd><AdminStatusBadge value={settingsData.application.environment} /></dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Canonical Web URL</dt>
                  <dd className="font-mono text-slate-800">{settingsData.application.webUrl}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">BullMQ Worker / Prefix</dt>
                  <dd className="font-mono text-slate-800">
                    {settingsData.runtime.workerEnabled ? 'Enabled' : 'Disabled'} ·{' '}
                    {settingsData.runtime.queuePrefix}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Slow Request Threshold / Log Level</dt>
                  <dd className="font-mono text-slate-800">
                    {settingsData.runtime.slowRequestThresholdMs}ms · {settingsData.runtime.logLevel}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Error Webhook Configured</dt>
                  <dd className="font-mono text-slate-800">
                    {settingsData.runtime.errorMonitoringWebhookConfigured ? 'Configured' : 'Not Set'}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">AI Copilot Governance</h2>
              <dl className="mt-3 divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Default Provider & Model</dt>
                  <dd className="font-mono text-slate-800">
                    {settingsData.aiGovernance.defaultProvider} ({settingsData.aiGovernance.defaultModel})
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">External Gateway Credentials</dt>
                  <dd className="font-mono text-slate-800">
                    Endpoint: {settingsData.aiGovernance.gatewayEndpointConfigured ? 'Set' : 'Local Only'} ·
                    API Key: {settingsData.aiGovernance.gatewayApiKeyConfigured ? 'Set (Redacted)' : 'Unset'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-500">Configured Tenant AI Policies</dt>
                  <dd className="font-mono text-slate-900">
                    {formatNumber(settingsData.aiGovernance.configuredTenantPoliciesCount)}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      ) : monitoringData ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminKpiCard
              label="PostgreSQL Dependency"
              value={monitoringData.dependencies.database.status.toUpperCase()}
              subtext={`Probe latency: ${monitoringData.dependencies.database.latencyMs}ms`}
              icon={<Database className="h-4 w-4" />}
              tone={monitoringData.dependencies.database.status === 'up' ? 'teal' : 'rose'}
            />
            <AdminKpiCard
              label="Redis Dependency"
              value={monitoringData.dependencies.redis.status.toUpperCase()}
              subtext={`Ping latency: ${monitoringData.dependencies.redis.latencyMs}ms`}
              icon={<Activity className="h-4 w-4" />}
              tone={monitoringData.dependencies.redis.status === 'up' ? 'teal' : 'rose'}
            />
            <AdminKpiCard
              label="API Latency (avg / p95)"
              value={`${monitoringData.monitoring.requests.avgLatencyMs}ms / ${monitoringData.monitoring.requests.p95LatencyMs}ms`}
              subtext={`Requests: ${formatNumber(monitoringData.monitoring.requests.total)} · 4xx: ${monitoringData.monitoring.requests.status4xx} · 5xx: ${monitoringData.monitoring.requests.status5xx}`}
            />
            <AdminKpiCard
              label="Process Memory & Uptime"
              value={`${monitoringData.monitoring.memory.heapUsedMb} MB`}
              subtext={`RSS: ${monitoringData.monitoring.memory.rssMb} MB · Uptime: ${formatNumber(monitoringData.monitoring.uptimeSeconds)}s`}
              icon={<Cpu className="h-4 w-4" />}
            />
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              BullMQ Queue Metrics ({monitoringData.queues.queue || 'system-tasks'})
            </h2>
            {monitoringData.queues.error ? (
              <p className="mt-2 text-xs text-rose-700">{monitoringData.queues.error}</p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {Object.entries(monitoringData.queues.counts ?? {}).map(([bucket, count]) => (
                  <div key={bucket} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="font-mono text-[11px] uppercase text-slate-500">{bucket}</p>
                    <p className="mt-1 text-lg font-semibold text-slate-900">{formatNumber(count)}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Captured Runtime Error Buffer ({monitoringData.monitoring.errors.capturedCount} total)
            </h2>
            {monitoringData.monitoring.errors.recentErrors.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState
                  title="Zero Unhandled Runtime Errors Captured"
                  description="Sanitized 5xx/exception events captured by ErrorMonitoringService appear here."
                />
              </div>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Timestamp</th>
                      <th className="px-3 py-2 font-medium">Severity</th>
                      <th className="px-3 py-2 font-medium">Code</th>
                      <th className="px-3 py-2 font-medium">Path</th>
                      <th className="px-3 py-2 font-medium">Sanitized Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monitoringData.monitoring.errors.recentErrors.map((err) => (
                      <tr key={err.id}>
                        <td className="px-3 py-2 text-slate-500">{formatDateTime(err.timestamp)}</td>
                        <td className="px-3 py-2"><AdminStatusBadge value={err.severity} /></td>
                        <td className="px-3 py-2 font-mono">{err.code}</td>
                        <td className="px-3 py-2 font-mono text-slate-600">{err.path || '—'}</td>
                        <td className="px-3 py-2 text-rose-800">{err.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </AdminShell>
  );
}
