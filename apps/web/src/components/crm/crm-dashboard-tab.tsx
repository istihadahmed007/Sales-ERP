'use client';

import { CheckCircle2, Clock, RefreshCw, TrendingUp, Users, Wallet } from 'lucide-react';
import { CrmDashboardResponse } from '@/lib/crm-client';

interface Props {
  dashboard: CrmDashboardResponse | null;
  loading: boolean;
  referenceTimeMs: number;
  onRefresh: () => void;
  onCompleteTask: (taskId: string) => Promise<void>;
}

export function CrmDashboardTab({
  dashboard,
  loading,
  referenceTimeMs,
  onRefresh,
  onCompleteTask,
}: Props) {
  if (loading && !dashboard) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading live CRM telemetry...
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        No CRM analytics available for the selected scope yet.
      </div>
    );
  }

  const { kpis } = dashboard;
  const maxStageCount = Math.max(1, ...dashboard.stageBreakdown.map((s) => s.count));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">CRM Performance Dashboard</h3>
          <p className="text-xs text-slate-500">
            Live database metrics scoped to your authorized tenant, companies, and branches.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Sync Metrics</span>
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>New Leads</span>
            <Users className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{kpis.newLeadsCount}</p>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.totalLeadsCount} total · {kpis.contactedLeadsCount} contacted
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Qualified Leads</span>
            <CheckCircle2 className="h-4 w-4 text-teal-700" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{kpis.qualifiedLeadsCount}</p>
          <p className="mt-1 text-xs text-slate-500">
            Active pipeline ${kpis.totalPipelineValue.toLocaleString()}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pending Follow-Ups</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{kpis.pendingFollowUpsCount}</p>
          <p className={`mt-1 text-xs ${kpis.overdueFollowUpsCount > 0 ? 'text-rose-600 font-medium' : 'text-slate-500'}`}>
            {kpis.overdueFollowUpsCount} overdue tasks
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Conversion Rate</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {kpis.conversionRatePercent}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.convertedLeadsCount} won · {kpis.winRateOnDecidedPercent}% win rate
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Customers &amp; Won Value</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            ${kpis.wonPipelineValue.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.customersCount} customers · {kpis.suppliersCount} suppliers
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Pipeline Stage Funnel</h4>
          <div className="mt-4 space-y-3">
            {dashboard.stageBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500">No leads created in pipeline stages yet.</p>
            ) : (
              dashboard.stageBreakdown.map((stage) => {
                const width = Math.max(6, Math.round((stage.count / maxStageCount) * 100));
                return (
                  <div key={stage.stageId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{stage.stageName}</span>
                      <span className="font-mono text-slate-600">
                        {stage.count} leads · ${stage.expectedValue.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${width}%`, backgroundColor: stage.color || '#0f766e' }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Upcoming Follow-Ups</h4>
          <div className="mt-3 divide-y divide-slate-100">
            {dashboard.upcomingFollowUps.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">No pending follow-ups scheduled.</p>
            ) : (
              dashboard.upcomingFollowUps.map((task) => {
                const overdue =
                  referenceTimeMs > 0 && new Date(task.dueAt).getTime() < referenceTimeMs;
                return (
                  <div key={task.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{task.title}</p>
                      <p className="text-slate-500">
                        {task.assignedTo?.displayName} ·{' '}
                        <span className={overdue ? 'font-medium text-rose-600' : ''}>
                          Due {new Date(task.dueAt).toLocaleString()}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onCompleteTask(task.id)}
                      className="shrink-0 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-medium text-teal-800 hover:bg-teal-100"
                    >
                      Complete
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="text-sm font-semibold text-slate-900">Salesperson Performance</h4>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-2 pr-4 font-medium">Salesperson</th>
                <th className="py-2 px-3 font-medium">Total Leads</th>
                <th className="py-2 px-3 font-medium">Qualified</th>
                <th className="py-2 px-3 font-medium">Converted</th>
                <th className="py-2 px-3 font-medium">Lost</th>
                <th className="py-2 px-3 font-medium">Conv. Rate</th>
                <th className="py-2 px-3 font-medium">Pipeline Value</th>
                <th className="py-2 px-3 font-medium">Won Value</th>
                <th className="py-2 px-3 font-medium">Tasks (Done/Pend)</th>
                <th className="py-2 pl-3 font-medium">Activities</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dashboard.salespersonPerformance.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-6 text-center text-slate-500">
                    No salesperson performance data recorded yet.
                  </td>
                </tr>
              ) : (
                dashboard.salespersonPerformance.map((sp) => (
                  <tr key={sp.userId}>
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-slate-900">{sp.displayName}</p>
                      <p className="text-slate-500">{sp.email}</p>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{sp.totalLeads}</td>
                    <td className="py-2.5 px-3 font-mono">{sp.qualifiedLeads}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-700 font-medium">
                      {sp.convertedLeads}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-rose-600">{sp.lostLeads}</td>
                    <td className="py-2.5 px-3 font-mono">{sp.conversionRatePercent}%</td>
                    <td className="py-2.5 px-3 font-mono">${sp.pipelineValue.toLocaleString()}</td>
                    <td className="py-2.5 px-3 font-mono font-medium">
                      ${sp.wonValue.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {sp.completedTasks} / {sp.pendingTasks}
                    </td>
                    <td className="py-2.5 pl-3 font-mono">{sp.activitiesLogged}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Lead Source Effectiveness</h4>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {dashboard.sourceBreakdown.length === 0 ? (
              <p className="py-4 text-slate-500">No source attribution records yet.</p>
            ) : (
              dashboard.sourceBreakdown.map((src) => (
                <div key={src.sourceId} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-medium text-slate-900">{src.sourceName}</span>
                    <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                      {src.channel}
                    </span>
                  </div>
                  <div className="font-mono text-slate-700">
                    {src.totalLeads} leads · {src.convertedLeads} won ({src.conversionRatePercent}%)
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-semibold text-slate-900">Lost Lead Reasons</h4>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {dashboard.lostReasonBreakdown.length === 0 ? (
              <p className="py-4 text-slate-500">No lost leads recorded in this scope.</p>
            ) : (
              dashboard.lostReasonBreakdown.map((reason) => (
                <div key={reason.lostReasonId} className="flex items-center justify-between py-2">
                  <span className="font-medium text-slate-900">{reason.reasonName}</span>
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 font-mono text-rose-700">
                    {reason.count}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
