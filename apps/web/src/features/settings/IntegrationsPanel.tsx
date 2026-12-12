'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  HealthStatusResponse,
  IntegrationConnectionSummary,
  IntegrationProvider,
  IntegrationStatus,
  SyncLogSummary,
} from '@salesflow/shared-types';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  Mail,
  PlugZap,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { useErp } from '@/features/store/useErp';
import { formatDateTime } from '@/utils/date';

interface DashboardPayload {
  infrastructure: HealthStatusResponse;
  connections: IntegrationConnectionSummary[];
  syncLogs: SyncLogSummary[];
  googleRedirectUri: string;
}

function StatusPill({ status }: { status: IntegrationStatus }) {
  const styles: Record<IntegrationStatus, string> = {
    CONNECTED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    NOT_CONFIGURED: 'border-[#dfdef0] bg-[#f4f4fa] text-[#52536b]',
    DISCONNECTED: 'border-[#dfdef0] bg-[#f4f4fa] text-[#52536b]',
    NEEDS_REAUTH: 'border-amber-200 bg-amber-50 text-amber-800',
    ERROR: 'border-rose-200 bg-rose-50 text-rose-700',
  };
  const labels: Record<IntegrationStatus, string> = {
    CONNECTED: 'Connected (Verified)',
    NOT_CONFIGURED: 'Credentials Missing',
    DISCONNECTED: 'Disconnected',
    NEEDS_REAUTH: 'Reconnect Required',
    ERROR: 'Connection Error',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[status]}`}
    >
      {status === 'CONNECTED' ? (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ) : (
        <AlertCircle className="h-3.5 w-3.5" />
      )}
      {labels[status]}
    </span>
  );
}

export function IntegrationsPanel() {
  const {
    authMode,
    accessToken,
    activeCompanyId,
    timezone,
    db,
    refreshWorkspace,
    pushToast,
  } = useErp();

  const canCallApi = Boolean(
    activeCompanyId && (authMode === 'disabled' || accessToken),
  );

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [overwriteManualSync, setOverwriteManualSync] = useState(false);

  // SMTP form
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFromEmail, setSmtpFromEmail] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('');

  const isAdminOrOwner =
    db.settings.currentUserRole === 'Owner' ||
    db.settings.currentUserRole === 'Admin';

  const loadDashboard = useCallback(async () => {
    if (!canCallApi || !activeCompanyId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardPayload>(
        '/integrations/dashboard',
        { accessToken, companyId: activeCompanyId },
      );
      setData(res);
      const smtpConn = res.connections.find((c) => c.provider === 'SMTP');
      if (smtpConn?.smtpConfig) {
        setSmtpHost(smtpConn.smtpConfig.host);
        setSmtpPort(String(smtpConn.smtpConfig.port));
        setSmtpSecure(smtpConn.smtpConfig.secure);
        setSmtpUser(smtpConn.smtpConfig.user);
        setSmtpFromEmail(smtpConn.smtpConfig.fromEmail);
        setSmtpFromName(smtpConn.smtpConfig.fromName);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load integration status.',
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeCompanyId, canCallApi]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const startGoogleOAuth = async (provider: 'GOOGLE_CONTACTS' | 'GMAIL') => {
    if (!canCallApi || !activeCompanyId) return;
    setBusyKey(`start-${provider}`);
    try {
      const res = await apiRequest<{ authUrl: string }>(
        `/integrations/google/${provider}/start`,
        { method: 'POST', accessToken, companyId: activeCompanyId },
      );
      window.location.href = res.authUrl;
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Google OAuth unavailable',
        description:
          err instanceof Error
            ? err.message
            : 'Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API server.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const testProvider = async (provider: IntegrationProvider) => {
    if (!canCallApi || !activeCompanyId) return;
    setBusyKey(`test-${provider}`);
    try {
      const res = await apiRequest<{ ok: boolean; detail: string }>(
        `/integrations/${provider}/test`,
        { method: 'POST', accessToken, companyId: activeCompanyId },
      );
      pushToast({
        type: 'success',
        title: `${provider.replace('_', ' ')} Verified`,
        description: res.detail,
      });
      await loadDashboard();
    } catch (err) {
      pushToast({
        type: 'error',
        title: `${provider.replace('_', ' ')} test failed`,
        description: err instanceof Error ? err.message : undefined,
      });
      await loadDashboard();
    } finally {
      setBusyKey(null);
    }
  };

  const syncGoogleContactsNow = async () => {
    if (!canCallApi || !activeCompanyId) return;
    setBusyKey('sync-contacts');
    try {
      const summary = await apiRequest<SyncLogSummary>(
        '/integrations/google-contacts/sync',
        {
          method: 'POST',
          accessToken,
          companyId: activeCompanyId,
          body: { overwriteManual: overwriteManualSync },
        },
      );
      pushToast({
        type: 'success',
        title: 'Google Contacts Synced',
        description: `${summary.importedCount} imported, ${summary.updatedCount} updated, ${summary.skippedCount} skipped.`,
      });
      await Promise.all([loadDashboard(), refreshWorkspace()]);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Google Contacts sync failed',
        description: err instanceof Error ? err.message : undefined,
      });
      await loadDashboard();
    } finally {
      setBusyKey(null);
    }
  };

  const exportGoogleContactsNow = async () => {
    if (!canCallApi || !activeCompanyId) return;
    setBusyKey('export-contacts');
    try {
      const res = await apiRequest<{
        exportedCount: number;
        updatedCount: number;
        skippedCount: number;
      }>('/integrations/google-contacts/export', {
        method: 'POST',
        accessToken,
        companyId: activeCompanyId,
        body: {},
      });
      pushToast({
        type: 'success',
        title: 'Contacts Exported to Google',
        description: `${res.exportedCount} created, ${res.updatedCount} updated, ${res.skippedCount} skipped.`,
      });
      await Promise.all([loadDashboard(), refreshWorkspace()]);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Google Contacts export failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const sendSmtpTestEmail = async () => {
    if (!canCallApi || !activeCompanyId) return;
    setBusyKey('test-email-SMTP');
    try {
      const res = await apiRequest<{ ok: boolean; toEmail: string; messageId: string }>(
        '/integrations/smtp/test-email',
        {
          method: 'POST',
          accessToken,
          companyId: activeCompanyId,
          body: {},
        },
      );
      pushToast({
        type: 'success',
        title: 'SMTP test email delivered',
        description: `Sent to ${res.toEmail} (ID: ${res.messageId}).`,
      });
      await loadDashboard();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'SMTP test email failed',
        description: err instanceof Error ? err.message : undefined,
      });
      await loadDashboard();
    } finally {
      setBusyKey(null);
    }
  };

  const disconnectProvider = async (provider: IntegrationProvider) => {
    if (!canCallApi || !activeCompanyId) return;
    const label = provider.replace('_', ' ');
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Disconnect ${label}? Stored credentials will be cleared.`)
    ) {
      return;
    }
    setBusyKey(`disconnect-${provider}`);
    try {
      await apiRequest(`/integrations/${provider}`, {
        method: 'DELETE',
        accessToken,
        companyId: activeCompanyId,
      });
      pushToast({
        type: 'info',
        title: `${label} disconnected`,
      });
      await loadDashboard();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Disconnect failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCallApi || !activeCompanyId) return;
    const parsedPort = Number.parseInt(smtpPort, 10);
    if (!Number.isFinite(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      pushToast({
        type: 'error',
        title: 'Invalid SMTP port',
        description: 'Port must be a number between 1 and 65535.',
      });
      return;
    }
    setBusyKey('save-smtp');
    try {
      await apiRequest('/integrations/smtp/configure', {
        method: 'POST',
        accessToken,
        companyId: activeCompanyId,
        body: {
          host: smtpHost.trim(),
          port: parsedPort,
          secure: smtpSecure,
          user: smtpUser.trim(),
          ...(smtpPass ? { pass: smtpPass } : {}),
          fromEmail: smtpFromEmail.trim(),
          fromName: smtpFromName.trim() || undefined,
        },
      });
      setSmtpPass('');
      pushToast({
        type: 'success',
        title: 'SMTP verified and saved',
        description: `Verified connection to ${smtpHost}:${parsedPort}`,
      });
      await loadDashboard();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'SMTP verification failed',
        description: err instanceof Error ? err.message : undefined,
      });
      await loadDashboard();
    } finally {
      setBusyKey(null);
    }
  };

  const pingWorkerQueue = async () => {
    if (!canCallApi || !activeCompanyId) return;
    setBusyKey('ping-worker');
    try {
      const res = await apiRequest<{ jobId: string; queue: string }>(
        '/health/worker-ping',
        { method: 'POST', accessToken, companyId: activeCompanyId },
      );
      pushToast({
        type: 'success',
        title: 'BullMQ Worker Job Enqueued',
        description: `Job ${res.jobId} queued on ${res.queue}.`,
      });
      await loadDashboard();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Queue ping failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-[#e6e5f5] bg-white p-8 text-center text-sm text-[#64657e]">
        Probing Supabase PostgreSQL, Redis/BullMQ, Google OAuth, and SMTP…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  const googleContacts = data?.connections.find(
    (c) => c.provider === 'GOOGLE_CONTACTS',
  );
  const gmailConn = data?.connections.find((c) => c.provider === 'GMAIL');
  const smtpConn = data?.connections.find((c) => c.provider === 'SMTP');

  return (
    <div className="space-y-6">
      {!isAdminOrOwner && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
          Only workspace Owners and Admins can connect, configure, or disconnect
          OAuth and SMTP credentials.
        </div>
      )}

      {/* Live Infrastructure Health */}
      {data && (
        <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-navy-900">
                <Database className="h-4 w-4 text-lavender-600" />
                Database &amp; Background Worker Status
              </h3>
              <p className="text-xs text-[#64657e]">
                Real-time connection probes performed by the API server on load.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={pingWorkerQueue}
                disabled={busyKey === 'ping-worker'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-lavender-50"
              >
                <Activity className="h-3.5 w-3.5 text-lavender-600" />
                Test BullMQ Queue
              </button>
              <button
                type="button"
                onClick={() => void loadDashboard()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-lavender-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                />
                Re-Probe
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-[#ececf7] bg-[#fafafe] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-navy-900">
                  Supabase PostgreSQL
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    data.infrastructure.dependencies.postgres.status === 'up'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {data.infrastructure.dependencies.postgres.status === 'up'
                    ? 'Connected'
                    : 'Unavailable'}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#64657e]">
                {data.infrastructure.dependencies.postgres.detail}
                {data.infrastructure.dependencies.postgres.latencyMs !== null &&
                  ` · ${data.infrastructure.dependencies.postgres.latencyMs}ms`}
              </p>
            </div>

            <div className="rounded-xl border border-[#ececf7] bg-[#fafafe] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-navy-900">
                  Redis / BullMQ Queue
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    data.infrastructure.dependencies.redis.status === 'up'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {data.infrastructure.dependencies.redis.status === 'up'
                    ? 'Connected'
                    : 'Unavailable'}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#64657e]">
                {data.infrastructure.dependencies.redis.detail}
                {data.infrastructure.dependencies.redis.latencyMs !== null &&
                  ` · ${data.infrastructure.dependencies.redis.latencyMs}ms`}
              </p>
            </div>

            <div className="rounded-xl border border-[#ececf7] bg-[#fafafe] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-navy-900">
                  Automation Engine
                </span>
                {(() => {
                  const pgUp =
                    data.infrastructure.dependencies.postgres.status === 'up';
                  const redisUp =
                    data.infrastructure.dependencies.redis.status === 'up';
                  const label =
                    pgUp && redisUp
                      ? 'Queue + Cron Ready'
                      : pgUp
                        ? 'DB Cron Only (Redis Offline)'
                        : 'Offline';
                  const tone =
                    pgUp && redisUp
                      ? 'bg-emerald-50 text-emerald-700'
                      : pgUp
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-rose-50 text-rose-700';
                  return (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}
                    >
                      {label}
                    </span>
                  );
                })()}
              </div>
              <p className="mt-1 text-xs text-[#64657e]">
                Last evaluation:{' '}
                {db.settings.automation.lastEvaluatedAt
                  ? formatDateTime(
                      db.settings.automation.lastEvaluatedAt,
                      timezone,
                    )
                  : 'Not evaluated yet'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* OAuth & Email Integrations */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Google Contacts */}
        {googleContacts && (
          <div className="flex flex-col justify-between rounded-2xl border border-[#e6e5f5] bg-white p-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-50 text-lavender-600">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-navy-900">
                      Google Contacts (People API)
                    </h4>
                    <p className="text-xs text-[#64657e]">
                      {googleContacts.accountEmail || 'No account linked'}
                    </p>
                  </div>
                </div>
                <StatusPill status={googleContacts.status} />
              </div>

              {!googleContacts.configuredInEnv && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Set <code>GOOGLE_CLIENT_ID</code> and{' '}
                  <code>GOOGLE_CLIENT_SECRET</code> on the backend and add{' '}
                  <code className="break-all">{data?.googleRedirectUri}</code>{' '}
                  as an authorized Google OAuth redirect URI.
                </p>
              )}

              {googleContacts.lastError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {googleContacts.lastError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2 text-xs text-[#64657e]">
                <div>
                  Last Sync:{' '}
                  <strong className="text-navy-900">
                    {formatDateTime(googleContacts.lastSyncAt, timezone)}
                  </strong>
                </div>
                <div>
                  Last Verified:{' '}
                  <strong className="text-navy-900">
                    {formatDateTime(googleContacts.lastVerifiedAt, timezone)}
                  </strong>
                </div>
              </div>

              {googleContacts.status === 'CONNECTED' && (
                <label className="flex items-center gap-2 text-xs text-[#52536b]">
                  <input
                    type="checkbox"
                    checked={overwriteManualSync}
                    onChange={(e) => setOverwriteManualSync(e.target.checked)}
                    className="rounded border-[#dfdef0] text-lavender-600"
                  />
                  Overwrite manually edited CRM contact fields during sync
                </label>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#f0f0f8] pt-3.5">
              {isAdminOrOwner && (
                <button
                  type="button"
                  disabled={busyKey === 'start-GOOGLE_CONTACTS'}
                  onClick={() => startGoogleOAuth('GOOGLE_CONTACTS')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
                >
                  <PlugZap className="h-3.5 w-3.5" />
                  {googleContacts.status === 'CONNECTED'
                    ? 'Reconnect Google'
                    : 'Connect Google Contacts'}
                </button>
              )}

              {googleContacts.status === 'CONNECTED' && (
                <>
                  <button
                    type="button"
                    disabled={busyKey === 'sync-contacts'}
                    onClick={syncGoogleContactsNow}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        busyKey === 'sync-contacts' ? 'animate-spin' : ''
                      }`}
                    />
                    Sync Now
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'export-contacts'}
                    onClick={exportGoogleContactsNow}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-lavender-50"
                  >
                    {busyKey === 'export-contacts'
                      ? 'Exporting…'
                      : 'Export to Google'}
                  </button>
                </>
              )}

              {isAdminOrOwner &&
                googleContacts.status !== 'DISCONNECTED' &&
                googleContacts.status !== 'NOT_CONFIGURED' && (
                <>
                  <button
                    type="button"
                    disabled={busyKey === 'test-GOOGLE_CONTACTS'}
                    onClick={() => testProvider('GOOGLE_CONTACTS')}
                    className="rounded-xl border border-[#dfdef0] px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-lavender-50"
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'disconnect-GOOGLE_CONTACTS'}
                    onClick={() => disconnectProvider('GOOGLE_CONTACTS')}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Gmail OAuth */}
        {gmailConn && (
          <div className="flex flex-col justify-between rounded-2xl border border-[#e6e5f5] bg-white p-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-50 text-lavender-600">
                    <Mail className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-navy-900">
                      Gmail OAuth (Send Mail)
                    </h4>
                    <p className="text-xs text-[#64657e]">
                      {gmailConn.accountEmail || 'No Gmail account connected'}
                    </p>
                  </div>
                </div>
                <StatusPill status={gmailConn.status} />
              </div>

              {!gmailConn.configuredInEnv && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Requires <code>GOOGLE_CLIENT_ID</code> and{' '}
                  <code>GOOGLE_CLIENT_SECRET</code> in server environment
                  variables.
                </p>
              )}

              {gmailConn.lastError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {gmailConn.lastError}
                </p>
              )}

              <div className="text-xs text-[#64657e]">
                Last Verified:{' '}
                <strong className="text-navy-900">
                  {formatDateTime(gmailConn.lastVerifiedAt, timezone)}
                </strong>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#f0f0f8] pt-3.5">
              {isAdminOrOwner && (
                <button
                  type="button"
                  disabled={busyKey === 'start-GMAIL'}
                  onClick={() => startGoogleOAuth('GMAIL')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
                >
                  <PlugZap className="h-3.5 w-3.5" />
                  {gmailConn.status === 'CONNECTED'
                    ? 'Reconnect Gmail'
                    : 'Connect Gmail'}
                </button>
              )}

              {isAdminOrOwner &&
                gmailConn.status !== 'DISCONNECTED' &&
                gmailConn.status !== 'NOT_CONFIGURED' && (
                <>
                  <button
                    type="button"
                    disabled={busyKey === 'test-GMAIL'}
                    onClick={() => testProvider('GMAIL')}
                    className="rounded-xl border border-[#dfdef0] px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-lavender-50"
                  >
                    Test Connection
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'disconnect-GMAIL'}
                    onClick={() => disconnectProvider('GMAIL')}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* SMTP Configuration */}
      <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender-50 text-lavender-600">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-navy-900">
                Custom SMTP Email Provider
              </h4>
              <p className="text-xs text-[#64657e]">
                Credentials are encrypted at rest with AES-256-GCM and verified
                live via SMTP handshake before marking connected.
              </p>
            </div>
          </div>
          {smtpConn && <StatusPill status={smtpConn.status} />}
        </div>

        {smtpConn?.lastError && (
          <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {smtpConn.lastError}
          </p>
        )}

        <form onSubmit={handleSaveSmtp} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                SMTP Host *
              </label>
              <input
                type="text"
                required
                disabled={!isAdminOrOwner}
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.hostinger.com / smtp.postmarkapp.com"
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Port *
              </label>
              <input
                type="number"
                required
                min={1}
                max={65535}
                disabled={!isAdminOrOwner}
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm tabular-nums text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                SMTP Username
              </label>
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                SMTP Password{' '}
                {smtpConn?.smtpConfig?.hasPassword ? '(Saved)' : ''}
              </label>
              <input
                type="password"
                disabled={!isAdminOrOwner}
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder={
                  smtpConn?.smtpConfig?.hasPassword
                    ? 'Leave blank to keep existing'
                    : 'Enter SMTP password / app key'
                }
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                From Email *
              </label>
              <input
                type="email"
                required
                disabled={!isAdminOrOwner}
                value={smtpFromEmail}
                onChange={(e) => setSmtpFromEmail(e.target.value)}
                placeholder="sales@yourcompany.com"
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                From Display Name
              </label>
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={smtpFromName}
                onChange={(e) => setSmtpFromName(e.target.value)}
                placeholder={db.settings.companyName}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 disabled:bg-[#f4f4fa]"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-medium text-[#52536b]">
                <input
                  type="checkbox"
                  disabled={!isAdminOrOwner}
                  checked={smtpSecure}
                  onChange={(e) => setSmtpSecure(e.target.checked)}
                  className="rounded border-[#dfdef0] text-lavender-600"
                />
                Use implicit TLS (Port 465)
              </label>
            </div>
          </div>

          {isAdminOrOwner && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busyKey === 'save-smtp'}
                className="rounded-xl bg-lavender-600 px-4 py-2 text-xs font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
              >
                {busyKey === 'save-smtp'
                  ? 'Verifying SMTP…'
                  : 'Save & Verify SMTP'}
              </button>
              {smtpConn &&
                smtpConn.status !== 'DISCONNECTED' &&
                smtpConn.status !== 'NOT_CONFIGURED' && (
                <>
                  <button
                    type="button"
                    disabled={busyKey === 'test-SMTP'}
                    onClick={() => testProvider('SMTP')}
                    className="rounded-xl border border-[#dfdef0] px-3 py-2 text-xs font-medium text-navy-900 hover:bg-lavender-50"
                  >
                    Test Connection
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'test-email-SMTP'}
                    onClick={() => void sendSmtpTestEmail()}
                    className="rounded-xl border border-[#dfdef0] px-3 py-2 text-xs font-medium text-navy-900 hover:bg-lavender-50"
                  >
                    {busyKey === 'test-email-SMTP'
                      ? 'Sending Test…'
                      : 'Send Test Email'}
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'disconnect-SMTP'}
                    onClick={() => disconnectProvider('SMTP')}
                    className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50"
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Sync & Integration Error Logs */}
      <div className="rounded-2xl border border-[#e6e5f5] bg-white p-5">
        <h3 className="mb-3 text-base font-semibold text-navy-900">
          Synchronization History &amp; Logs
        </h3>
        {!data || data.syncLogs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#dcdbf3] py-6 text-center text-xs text-[#8a8ba6]">
            No Google Contacts or CSV contact sync operations recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] text-left text-xs">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-3 py-2.5">Provider</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Imported</th>
                  <th className="px-3 py-2.5 text-right">Updated</th>
                  <th className="px-3 py-2.5 text-right">Skipped</th>
                  <th className="px-3 py-2.5">Started</th>
                  <th className="px-3 py-2.5">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {data.syncLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-3 py-2.5 font-medium text-navy-900">
                      {log.provider}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          log.status === 'SUCCEEDED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : log.status === 'FAILED'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {log.importedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {log.updatedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {log.skippedCount}
                    </td>
                    <td className="px-3 py-2.5 text-[#64657e]">
                      {formatDateTime(log.startedAt, timezone)}
                    </td>
                    <td className="max-w-[240px] truncate px-3 py-2.5 text-rose-700">
                      {log.errorMessage || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
