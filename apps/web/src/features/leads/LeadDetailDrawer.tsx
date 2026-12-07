'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Archive,
  Building2,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Edit3,
  FileSpreadsheet,
  Mail,
  Phone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  LEAD_STAGES,
  TASK_PRIORITIES,
  type Lead,
  type LeadStage,
  type TaskPriority,
} from '@salesflow/shared-types';
import {
  Badge,
  EmailStatusBadge,
  LeadStageBadge,
  PriorityBadge,
} from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import {
  addDaysISO,
  formatDate,
  formatDateTime,
  formatRelativeDayLabel,
  isDateBefore,
  todayISO,
} from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { getStalledDays, isLeadStalled } from '../automation/automationEngine';
import { useErp } from '../store/useErp';

interface LeadDetailDrawerProps {
  lead: Lead | null;
  open: boolean;
  onClose: () => void;
  onEdit: (lead: Lead) => void;
  onCreateQuote: (lead: Lead) => void;
}

export function LeadDetailDrawer({
  lead,
  open,
  onClose,
  onEdit,
  onCreateQuote,
}: LeadDetailDrawerProps) {
  const {
    db,
    currency,
    timezone,
    moveLeadStage,
    archiveLead,
    addFollowUpTask,
    toggleFollowUpTask,
    deleteFollowUpTask,
    convertLeadToCustomer,
    openEmailComposer,
  } = useErp();

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState(() =>
    addDaysISO(todayISO(new Date(), timezone), 2),
  );
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('Medium');

  const today = todayISO(new Date(), timezone);

  const tasks = useMemo(() => {
    if (!lead) return [];
    return db.followUps
      .filter((t) => t.leadId === lead.id)
      .sort(
        (a, b) =>
          Number(a.completed) - Number(b.completed) ||
          a.dueDate.localeCompare(b.dueDate),
      );
  }, [db.followUps, lead]);

  const activities = useMemo(() => {
    if (!lead) return [];
    return db.activities
      .filter((a) => a.entityType === 'lead' && a.entityId === lead.id)
      .slice(0, 12);
  }, [db.activities, lead]);

  const leadEmails = useMemo(() => {
    if (!lead) return [];
    return db.recentEmails.filter(
      (e) =>
        e.leadId === lead.id ||
        (lead.email && e.toEmail.toLowerCase() === lead.email.toLowerCase()),
    );
  }, [db.recentEmails, lead]);

  if (!lead) return null;

  const linkedCustomer = lead.customerId
    ? db.customers.find((c) => c.id === lead.customerId)
    : undefined;
  const stalled = isLeadStalled(
    lead,
    db.settings.automation.stalledOpportunityDays,
    today,
  );
  const stalledDays = getStalledDays(lead, today);

  const handleAddTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await addFollowUpTask({
      leadId: lead.id,
      title: taskTitle.trim(),
      dueDate: taskDue || today,
      priority: taskPriority,
      owner: lead.owner,
    });
    setTaskTitle('');
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={lead.company}
      subtitle={`${lead.name} • ${lead.source}`}
      headerActions={
        <>
          {lead.email && (
            <button
              type="button"
              onClick={() =>
                openEmailComposer({
                  toEmail: lead.email,
                  recipientLabel: `${lead.name} (${lead.company})`,
                  leadId: lead.id,
                  contactId: lead.contactId,
                  customerId: lead.customerId,
                  templateKey: 'follow_up',
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-lavender-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-lavender-700"
            >
              <Mail className="h-3.5 w-3.5" />
              Send Email
            </button>
          )}
          <button
            type="button"
            onClick={() => onEdit(lead)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#deddf0] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <LeadStageBadge stage={lead.status} />
              {stalled && (
                <Badge tone="amber">Inactive {stalledDays}d</Badge>
              )}
              {lead.archived && <Badge tone="slate">Archived</Badge>}
            </div>
            <p className="text-xl font-bold text-navy-900 tabular-nums">
              {formatCurrency(lead.estimatedValue, currency)}
            </p>
            <p className="text-xs text-slate-500">
              Expected close: {formatDate(lead.expectedCloseDate)} • Owner:{' '}
              {lead.owner}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Update lead stage"
              value={lead.status}
              onChange={(e) =>
                void moveLeadStage(lead.id, e.target.value as LeadStage)
              }
              className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {LEAD_STAGES.map((s) => (
                <option key={s} value={s}>
                  Stage: {s}
                </option>
              ))}
            </select>

            {!linkedCustomer ? (
              <button
                type="button"
                onClick={() => void convertLeadToCustomer(lead.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
              >
                <UserCheck className="h-3.5 w-3.5" />
                Convert to Customer
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onCreateQuote(lead)}
                className="inline-flex items-center gap-1 rounded-lg bg-lavender-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-lavender-700"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Create Quote
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-[#e8e7f5] p-3">
            <p className="text-xs font-medium text-slate-500">
              Contact Details
            </p>
            <div className="mt-2 space-y-1.5 text-xs text-slate-700">
              <p className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                {lead.email || 'No email'}
              </p>
              <p className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                {lead.phone || 'No phone'}
              </p>
              <p className="flex items-center gap-2">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                {linkedCustomer ? (
                  <Link
                    href={`/customers/${linkedCustomer.id}`}
                    onClick={onClose}
                    className="font-medium text-lavender-700 hover:underline"
                  >
                    {linkedCustomer.companyName || linkedCustomer.name} (
                    {linkedCustomer.accountCode})
                  </Link>
                ) : (
                  'Prospect (not yet converted)'
                )}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#e8e7f5] p-3">
            <p className="text-xs font-medium text-slate-500">
              Notes &amp; Follow-up
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              {lead.notes || 'No qualification notes added yet.'}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Next follow-up:{' '}
              <strong className="text-slate-800">
                {lead.nextFollowUp
                  ? `${formatDate(lead.nextFollowUp)} (${formatRelativeDayLabel(lead.nextFollowUp, today)})`
                  : 'None scheduled'}
              </strong>
            </p>
          </div>
        </div>

        {/* Follow-up Tasks */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-navy-900">
            Follow-Up Tasks ({tasks.filter((t) => !t.completed).length} open)
          </h3>

          <form
            onSubmit={(e) => void handleAddTask(e)}
            className="grid grid-cols-1 gap-2 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-3 sm:grid-cols-12"
          >
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Schedule follow-up call or proposal check-in..."
              className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs sm:col-span-6 focus:border-lavender-500 focus:outline-hidden"
            />
            <input
              type="date"
              value={taskDue}
              onChange={(e) => setTaskDue(e.target.value)}
              className="rounded-lg border border-[#deddf0] bg-white px-2 py-1.5 text-xs sm:col-span-3"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              className="rounded-lg border border-[#deddf0] bg-white px-2 py-1.5 text-xs sm:col-span-2"
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <button
              type="submit"
              aria-label="Add follow-up task"
              className="inline-flex items-center justify-center rounded-lg bg-lavender-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-lavender-700 sm:col-span-1"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
            </button>
          </form>

          {tasks.length === 0 ? (
            <p className="text-xs text-slate-500">
              No follow-up tasks created for this lead yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-[#e8e7f5]">
              {tasks.map((task) => {
                const isOver =
                  !task.completed && isDateBefore(task.dueDate, today);
                return (
                  <li
                    key={task.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => void toggleFollowUpTask(task.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      {task.completed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`truncate font-medium ${
                            task.completed
                              ? 'text-slate-400 line-through'
                              : 'text-navy-900'
                          }`}
                        >
                          {task.title}
                        </p>
                        <p
                          className={
                            isOver
                              ? 'font-medium text-rose-600'
                              : 'text-slate-500'
                          }
                        >
                          Due {formatDate(task.dueDate)} •{' '}
                          {formatRelativeDayLabel(task.dueDate, today)}
                        </p>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <PriorityBadge priority={task.priority} />
                      <button
                        type="button"
                        onClick={() => void deleteFollowUpTask(task.id)}
                        aria-label="Delete task"
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Email History */}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-navy-900">
            Email Communication ({leadEmails.length})
          </h3>
          {leadEmails.length === 0 ? (
            <p className="text-xs text-slate-500">
              No emails sent to this lead yet.
            </p>
          ) : (
            <div className="space-y-2">
              {leadEmails.map((em) => (
                <div
                  key={em.id}
                  className="rounded-xl border border-[#e8e7f5] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-navy-900">
                      {em.subject}
                    </span>
                    <EmailStatusBadge status={em.status} />
                  </div>
                  <p className="mt-1 text-slate-500">
                    To: {em.toEmail} • {formatDateTime(em.sentAt ?? em.createdAt, timezone)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Activity Timeline */}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-navy-900">
            Activity History
          </h3>
          {activities.length === 0 ? (
            <p className="text-xs text-slate-500">No recorded activity yet.</p>
          ) : (
            <div className="space-y-2">
              {activities.map((act) => (
                <div
                  key={act.id}
                  className="rounded-xl border border-slate-100 bg-[#fafafe] px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-navy-900">
                      {act.title}
                    </span>
                    <span className="text-slate-400">
                      {formatDateTime(act.createdAt, timezone)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{act.description}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="flex justify-end border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => {
              void archiveLead(lead.id, !lead.archived);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            <Archive className="h-3.5 w-3.5" />
            {lead.archived ? 'Restore from Archive' : 'Archive Lead'}
          </button>
        </div>
      </div>
    </Drawer>
  );
}
