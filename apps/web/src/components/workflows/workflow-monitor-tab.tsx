'use client';

import { useState } from 'react';
import { WORKFLOW_EVENT_KEYS } from '@salesflow/shared';
import {
  Activity,
  CheckCircle2,
  Clock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/crm-client';
import {
  CommunicationDeliveryLogRecord,
  WorkflowApprovalRequestRecord,
  WorkflowExecutionRecord,
  WorkflowMonitoringStats,
} from '@/lib/workflows-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  executions: WorkflowExecutionRecord[];
  approvals: WorkflowApprovalRequestRecord[];
  deliveries: CommunicationDeliveryLogRecord[];
  stats: WorkflowMonitoringStats | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

const EXEC_BADGE: Record<WorkflowExecutionRecord['status'], string> = {
  PENDING: 'bg-slate-100 text-slate-700',
  RUNNING: 'bg-indigo-100 text-indigo-800',
  WAITING_DELAY: 'bg-amber-100 text-amber-800',
  WAITING_APPROVAL: 'bg-rose-100 text-rose-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  PARTIALLY_FAILED: 'bg-amber-100 text-amber-900',
  FAILED: 'bg-rose-100 text-rose-900',
  CANCELLED: 'bg-slate-200 text-slate-600',
};

const ALL_EVENTS = Object.values(WORKFLOW_EVENT_KEYS);

export function WorkflowMonitorTab({
  accessToken,
  tenantId,
  companyId,
  executions,
  approvals,
  deliveries,
  stats,
  onRefresh,
  onNotify,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [eventName, setEventName] = useState<string>(WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED);
  const [idemKey, setIdemKey] = useState('');
  const [payloadJson, setPayloadJson] = useState(
    '{\n  "bookingNumber": "BKG-2026-100",\n  "guestName": "Alex Rivera",\n  "phone": "+15551234567",\n  "email": "alex@example.com",\n  "expectedValue": 12500,\n  "visaStatus": "APPROVED"\n}',
  );
  const [channelFilter, setChannelFilter] = useState('');

  async function handleDispatchEvent(e: React.FormEvent) {
    e.preventDefault();
    let parsedPayload: Record<string, unknown>;
    try {
      parsedPayload = JSON.parse(payloadJson) as Record<string, unknown>;
    } catch {
      onNotify('Invalid JSON payload syntax.', 'err');
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest<{ matchedWorkflows: number }>(
        accessToken,
        `/tenants/${tenantId}/workflows/events/dispatch`,
        {
          method: 'POST',
          body: JSON.stringify({
            companyId: companyId || undefined,
            eventName,
            idempotencyKey: idemKey || undefined,
            payload: parsedPayload,
          }),
        },
      );
      onNotify(`Event '${eventName}' dispatched cleanly (matched ${res.matchedWorkflows} active workflows).`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to dispatch event', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function runSweep(kind: 'schedules' | 'delays') {
    setBusy(true);
    try {
      const path =
        kind === 'schedules'
          ? `/tenants/${tenantId}/workflows/schedules/run-due`
          : `/tenants/${tenantId}/workflows/process-due`;
      await apiRequest(accessToken, path, { method: 'POST', body: JSON.stringify({}) });
      onNotify(
        kind === 'schedules'
          ? 'Scheduled workflows & overdue SLA event sweeps executed.'
          : 'Due delayed steps & retries processed.',
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Sweep failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleApprovalDecision(approvalId: string, decision: 'approve' | 'reject') {
    setBusy(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/workflows/approvals/${approvalId}/${decision}`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason:
              decision === 'approve'
                ? 'Authorized in Workflow Governance Monitor'
                : 'Rejected in Workflow Governance Monitor',
          }),
        },
      );
      onNotify(`Approval request ${decision === 'approve' ? 'approved & resumed' : 'rejected'}.`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Decision failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryExecution(executionId: string) {
    setBusy(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/workflows/executions/${executionId}/retry`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      onNotify('Execution retry invoked.');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Retry failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  const visibleDeliveries = channelFilter
    ? deliveries.filter((d) => d.channel === channelFilter)
    : deliveries;

  return (
    <div className="space-y-6">
      {/* Live Execution Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Workflows Active / Total</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900">
            {stats?.activeWorkflows ?? 0} / {stats?.totalWorkflows ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Avg Run: {stats?.avgDurationMs ?? 0} ms · Test Runs: {stats?.testExecutions ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Executions Completed / Failed</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-800">
            {stats?.completedExecutions ?? 0} /{' '}
            <span className="text-rose-700">{stats?.failedExecutions ?? 0}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Total Runs: {stats?.totalExecutions ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Paused Governance &amp; Delays</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-700">
            {stats?.pendingApprovals ?? 0} Approvals · {stats?.waitingDelayExecutions ?? 0} Delays
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Waiting runs require explicit RBAC approval or timer completion
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Channel Telemetry</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900">
            {stats?.deliveriesSent ?? 0} Sent
          </p>
          <p className="mt-1 text-xs text-rose-700">
            Blocked: {stats?.deliveriesBlocked ?? 0} · Failed: {stats?.deliveriesFailed ?? 0}
          </p>
        </div>
      </div>

      {/* Event Simulator & Schedule Sweeps */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleDispatchEvent}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs"
        >
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Play className="h-4 w-4 text-teal-700" />
            <span>Dispatch Event &amp; Idempotency Console</span>
          </h4>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
            >
              {ALL_EVENTS.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </select>
            <input
              placeholder="Idempotency key (optional)"
              value={idemKey}
              onChange={(e) => setIdemKey(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
          </div>
          <textarea
            rows={4}
            value={payloadJson}
            onChange={(e) => setPayloadJson(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-[11px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runSweep('schedules')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Run Schedules &amp; Overdue SLAs</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => runSweep('delays')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Process Delayed Steps</span>
              </button>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Dispatch Event
            </button>
          </div>
        </form>

        {/* Sensitive Action Approvals Queue */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-rose-700" />
            <span>Sensitive Action Approval Queue ({approvals.length})</span>
          </h4>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {approvals.length === 0 ? (
              <p className="text-slate-500">No workflow approval requests recorded yet.</p>
            ) : (
              approvals.map((app) => (
                <div
                  key={app.id}
                  className={`rounded-lg border p-3 ${
                    app.status === 'PENDING'
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{app.title}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-semibold border border-slate-200">
                      {app.status} · {app.requiredPermission}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{app.summary}</p>
                  {app.status === 'PENDING' ? (
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApprovalDecision(app.id, 'approve')}
                        className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Approve &amp; Resume</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApprovalDecision(app.id, 'reject')}
                        className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2.5 py-1 text-[11px] text-rose-700"
                      >
                        <XCircle className="h-3 w-3" />
                        <span>Reject</span>
                      </button>
                    </div>
                  ) : (
                    app.decisionReason && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Decision: {app.decisionReason} ({app.decidedBy?.displayName ?? 'Admin'})
                      </p>
                    )
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Execution History & Retry Monitor */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity className="h-4 w-4 text-indigo-700" />
          <span>Workflow Execution History &amp; Step Trace ({executions.length})</span>
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Run #</th>
                <th className="px-3 py-2">Workflow &amp; Event</th>
                <th className="px-3 py-2">Status &amp; Retries</th>
                <th className="px-3 py-2">Step Timeline</th>
                <th className="px-3 py-2 text-right">Recovery</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {executions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                    No executions recorded yet.
                  </td>
                </tr>
              ) : (
                executions.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-mono font-semibold text-slate-900">
                        {ex.executionNumber}
                      </div>
                      {ex.isTestRun && (
                        <span className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          {ex.simulateOnly ? 'TEST DRY-RUN' : 'TEST LIVE'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-medium text-slate-900">{ex.workflow?.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {ex.eventName} · id:{ex.idempotencyKey.slice(0, 18)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${EXEC_BADGE[ex.status]}`}
                      >
                        {ex.status}
                      </span>
                      {ex.retryCount > 0 && (
                        <div className="mt-1 text-[11px] text-amber-700">
                          Retries: {ex.retryCount}
                        </div>
                      )}
                      {ex.errorMessage && (
                        <div className="mt-0.5 max-w-xs text-[11px] text-rose-700">
                          {ex.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex flex-wrap gap-1">
                        {ex.steps.map((s) => (
                          <span
                            key={s.id}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                              s.status === 'COMPLETED'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : s.status === 'FAILED' || s.status === 'BLOCKED'
                                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                          >
                            {s.nodeId}:{s.actionType ?? s.nodeType}#{s.attemptNumber} ({s.status})
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right align-top">
                      {(ex.status === 'FAILED' ||
                        ex.status === 'WAITING_DELAY' ||
                        ex.status === 'PARTIALLY_FAILED') && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRetryExecution(ex.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Retry</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Channel Delivery Audit Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-teal-700" />
            <span>Email, Approved WhatsApp, Webhook &amp; In-App Delivery Logs ({visibleDeliveries.length})</span>
          </h4>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
          >
            <option value="">All Channels</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="EMAIL">Email</option>
            <option value="WEBHOOK">Webhook</option>
            <option value="IN_APP">In-App</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Channel</th>
                <th className="px-3 py-2">Recipient / URL</th>
                <th className="px-3 py-2">Status &amp; HTTP</th>
                <th className="px-3 py-2">Rendered Payload / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleDeliveries.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                    No channel deliveries recorded yet.
                  </td>
                </tr>
              ) : (
                visibleDeliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{d.channel}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{d.recipient}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          d.status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-800'
                            : d.status === 'SIMULATED'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {d.status}
                        {d.httpStatus ? ` (${d.httpStatus})` : ''}
                      </span>
                    </td>
                    <td className="px-3 py-2 max-w-md truncate font-mono text-[11px] text-slate-600">
                      {d.errorMessage || d.renderedBody}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
