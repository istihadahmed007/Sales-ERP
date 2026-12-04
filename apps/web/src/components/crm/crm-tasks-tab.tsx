'use client';

import { useState } from 'react';
import { CalendarClock, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import {
  apiRequest,
  CompanyRecord,
  CrmLead,
  CrmParty,
  CrmTask,
  TenantMemberRecord,
} from '@/lib/crm-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companies: CompanyRecord[];
  selectedCompanyId: string;
  tasks: CrmTask[];
  leads: CrmLead[];
  parties: CrmParty[];
  members: TenantMemberRecord[];
  referenceTimeMs: number;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function CrmTasksTab({
  accessToken,
  tenantId,
  companies,
  selectedCompanyId,
  tasks,
  leads,
  parties,
  members,
  referenceTimeMs,
  onRefresh,
  onNotify,
}: Props) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED'>('ALL');
  const [showCreate, setShowCreate] = useState(false);
  const [companyId, setCompanyId] = useState(selectedCompanyId || companies[0]?.id || '');
  const [leadId, setLeadId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [title, setTitle] = useState('');
  const [taskType, setTaskType] = useState<'FOLLOW_UP' | 'CALL' | 'MEETING' | 'TODO'>('FOLLOW_UP');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [dueAt, setDueAt] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  const [assignedToUserId, setAssignedToUserId] = useState('');

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const targetCompanyId = companyId || selectedCompanyId || companies[0]?.id;
    if (!targetCompanyId) {
      onNotify('Select a company first.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: targetCompanyId,
          leadId: leadId || undefined,
          partyId: partyId || undefined,
          title,
          taskType,
          priority,
          dueAt: new Date(dueAt).toISOString(),
          assignedToUserId: assignedToUserId || undefined,
        }),
      });
      setTitle('');
      setShowCreate(false);
      onNotify('Follow-up task scheduled');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create task', 'err');
    }
  }

  async function handleComplete(taskId: string) {
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/tasks/${taskId}/complete`, {
        method: 'POST',
      });
      onNotify('Task completed');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to complete task', 'err');
    }
  }

  async function handleDelete(taskId: string) {
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/tasks/${taskId}`, {
        method: 'DELETE',
      });
      onNotify('Task deleted');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete task', 'err');
    }
  }

  const filtered = tasks.filter((t) => (statusFilter === 'ALL' ? true : t.status === statusFilter));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(['ALL', 'PENDING', 'IN_PROGRESS', 'COMPLETED'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                statusFilter === status
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-300 bg-white text-slate-700'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Schedule Follow-Up / Task</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateTask}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3"
        >
          <select
            value={companyId || selectedCompanyId || companies[0]?.id || ''}
            onChange={(e) => setCompanyId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            required
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Task title *"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            required
          />
          <input
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            required
          />
          <select
            value={taskType}
            onChange={(e) =>
              setTaskType(e.target.value as 'FOLLOW_UP' | 'CALL' | 'MEETING' | 'TODO')
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="FOLLOW_UP">Follow-Up</option>
            <option value="CALL">Call</option>
            <option value="MEETING">Meeting</option>
            <option value="TODO">General To-Do</option>
          </select>
          <select
            value={priority}
            onChange={(e) =>
              setPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT')
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="LOW">Low Priority</option>
            <option value="MEDIUM">Medium Priority</option>
            <option value="HIGH">High Priority</option>
            <option value="URGENT">Urgent</option>
          </select>
          <select
            value={assignedToUserId}
            onChange={(e) => setAssignedToUserId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="">Assign to self</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user.displayName}
              </option>
            ))}
          </select>
          <select
            value={leadId}
            onChange={(e) => setLeadId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="">Link to Lead (optional)</option>
            {leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code} · {l.fullName}
              </option>
            ))}
          </select>
          <select
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="">Link to Customer/Supplier (optional)</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white"
            >
              Create Task
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-600"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Task</th>
              <th className="px-4 py-3 font-medium">Type / Priority</th>
              <th className="px-4 py-3 font-medium">Related Record</th>
              <th className="px-4 py-3 font-medium">Assignee</th>
              <th className="px-4 py-3 font-medium">Due Date</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No tasks matching filter.
                </td>
              </tr>
            ) : (
              filtered.map((task) => {
                const overdue =
                  task.status !== 'COMPLETED' &&
                  referenceTimeMs > 0 &&
                  new Date(task.dueAt).getTime() < referenceTimeMs;
                return (
                  <tr key={task.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{task.title}</td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px]">
                        {task.taskType} · {task.priority}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {task.lead ? `${task.lead.code} (${task.lead.fullName})` : task.party ? `${task.party.code} (${task.party.name})` : 'General'}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{task.assignedTo?.displayName}</td>
                    <td className={`px-4 py-3 font-mono ${overdue ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5" />
                        {new Date(task.dueAt).toLocaleString()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          task.status === 'COMPLETED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : overdue
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {task.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {task.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => void handleComplete(task.id)}
                            className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Done
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(task.id)}
                          className="rounded p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
