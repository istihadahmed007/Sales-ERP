import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Building2,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  FileSpreadsheet,
  Mail,
  Phone,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  LeadStageBadge,
  PriorityBadge,
} from '../../components/ui/Badge';
import { Drawer } from '../../components/ui/Drawer';
import { ConfirmDialog } from '../../components/ui/Modal';
import {
  LEAD_STAGES,
  TASK_PRIORITIES,
  type Lead,
  type LeadStage,
  type TaskPriority,
} from '../../types/erp';
import {
  formatDate,
  formatDateTime,
  formatRelativeDayLabel,
  isDateBefore,
  todayISO,
} from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import {
  getStalledDays,
  isLeadOverdue,
  isLeadStalled,
} from '../automation/automationEngine';
import { useErp } from '../store/useErp';

interface LeadDetailDrawerProps {
  lead: Lead | null;
  onClose: () => void;
  onEdit: (lead: Lead) => void;
}

export function LeadDetailDrawer({
  lead,
  onClose,
  onEdit,
}: LeadDetailDrawerProps) {
  const {
    db,
    moveLeadStage,
    toggleArchiveLead,
    convertLeadToCustomer,
    addFollowUpTask,
    toggleFollowUpTask,
    deleteFollowUpTask,
  } = useErp();
  const navigate = useNavigate();

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState(todayISO());
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('Medium');
  const [taskOwner, setTaskOwner] = useState('');
  const [taskError, setTaskError] = useState('');
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);

  if (!lead) return null;

  const today = todayISO();
  const leadTasks = db.followUps
    .filter((t) => t.leadId === lead.id)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || a.dueDate.localeCompare(b.dueDate));
  const overdue = isLeadOverdue(lead, db.followUps, today);
  const stalled = isLeadStalled(
    lead,
    db.settings.automation.stalledOpportunityDays,
    today,
  );
  const stalledDays = getStalledDays(lead, today);
  const linkedCustomer = lead.customerId
    ? db.customers.find((c) => c.id === lead.customerId)
    : null;

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) {
      setTaskError('Enter a follow-up action description.');
      return;
    }
    if (!taskDue) {
      setTaskError('Select a due date.');
      return;
    }
    addFollowUpTask({
      leadId: lead.id,
      title: taskTitle,
      dueDate: taskDue,
      priority: taskPriority,
      owner: taskOwner || lead.owner,
    });
    setTaskTitle('');
    setTaskError('');
  };

  const handleCreateQuote = () => {
    const cust = linkedCustomer ?? convertLeadToCustomer(lead.id);
    if (cust) {
      onClose();
      navigate(`/quotes?newForCustomer=${cust.id}&leadId=${lead.id}`);
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(lead)}
        onClose={onClose}
        title={lead.company}
        subtitle={`${lead.name} • ${lead.source} • Owner: ${lead.owner}`}
        headerActions={
          <button
            type="button"
            onClick={() => onEdit(lead)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
        }
      >
        <div className="space-y-6">
          {/* Status & Automation Flags */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <LeadStageBadge stage={lead.status} />
                {lead.archived && <Badge tone="slate">Archived</Badge>}
                {overdue && (
                  <Badge tone="rose">
                    <Clock className="h-3 w-3" /> Overdue follow-up
                  </Badge>
                )}
                {stalled && (
                  <Badge tone="amber">
                    <AlertTriangle className="h-3 w-3" /> Stalled ({stalledDays}d
                    no activity)
                  </Badge>
                )}
              </div>
              <p className="text-lg font-semibold text-navy-900 tabular-nums">
                Est. Value: {formatCurrency(lead.estimatedValue)}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label
                className="text-xs font-medium text-slate-600"
                htmlFor="drawer-stage-select"
              >
                Stage:
              </label>
              <select
                id="drawer-stage-select"
                value={lead.status}
                onChange={(e) =>
                  moveLeadStage(lead.id, e.target.value as LeadStage)
                }
                className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-lavender-500 focus:outline-hidden"
              >
                {LEAD_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Contact & Key Dates */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[#e8e7f5] p-3 text-xs">
              <p className="font-medium text-slate-500">Contact Details</p>
              <div className="mt-2 space-y-1.5 text-slate-700">
                <p className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  <span>{lead.email || 'No email recorded'}</span>
                </p>
                <p className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  <span>{lead.phone || 'No phone recorded'}</span>
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[#e8e7f5] p-3 text-xs">
              <p className="font-medium text-slate-500">Timeline</p>
              <div className="mt-2 space-y-1.5 text-slate-700 tabular-nums">
                <p className="flex items-center gap-2">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Expected close: {formatDate(lead.expectedCloseDate)}</span>
                </p>
                <p className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  <span>
                    Next follow-up:{' '}
                    {lead.nextFollowUp
                      ? `${formatDate(lead.nextFollowUp)} (${formatRelativeDayLabel(lead.nextFollowUp, today)})`
                      : 'None scheduled'}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Last activity: {formatDateTime(lead.lastActivityAt)}
                </p>
              </div>
            </div>
          </div>

          {/* Notes */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Opportunity Notes
            </h3>
            <p className="mt-1.5 rounded-lg border border-[#e8e7f5] bg-[#fafafe] p-3 text-sm leading-relaxed text-slate-700">
              {lead.notes || 'No notes recorded yet.'}
            </p>
          </div>

          {/* Quick Conversion & Quote Actions */}
          <div className="flex flex-wrap items-center gap-2.5 border-y border-[#e8e7f5] py-3.5">
            {linkedCustomer ? (
              <Link
                to={`/customers/${linkedCustomer.id}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                <Building2 className="h-3.5 w-3.5 text-lavender-700" />
                View Customer ({linkedCustomer.accountCode})
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => convertLeadToCustomer(lead.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                <Building2 className="h-3.5 w-3.5 text-lavender-700" />
                Convert to Customer
              </button>
            )}

            <button
              type="button"
              onClick={handleCreateQuote}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3 py-2 text-xs font-medium text-white hover:bg-lavender-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Create Quote
            </button>

            <button
              type="button"
              onClick={() => setConfirmArchiveOpen(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-[#fafafe]"
            >
              {lead.archived ? (
                <>
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Restore Lead
                </>
              ) : (
                <>
                  <Archive className="h-3.5 w-3.5" />
                  Archive
                </>
              )}
            </button>
          </div>

          {/* Follow-up Tasks */}
          <div>
            <h3 className="mb-3 text-sm font-semibold text-navy-900">
              Follow-up Tasks ({leadTasks.length})
            </h3>

            <form
              onSubmit={handleAddTask}
              className="mb-4 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-3.5"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-12">
                  <input
                    type="text"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Add follow-up action (e.g. Call buyer with pallet quote)..."
                    aria-label="Follow-up task description"
                    className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-1.5 text-sm focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
                <div className="sm:col-span-4">
                  <input
                    type="date"
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)}
                    aria-label="Follow-up due date"
                    className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
                  />
                </div>
                <div className="sm:col-span-3">
                  <select
                    value={taskPriority}
                    onChange={(e) =>
                      setTaskPriority(e.target.value as TaskPriority)
                    }
                    aria-label="Follow-up priority"
                    className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <select
                    value={taskOwner || lead.owner}
                    onChange={(e) => setTaskOwner(e.target.value)}
                    aria-label="Follow-up owner"
                    className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
                  >
                    {db.settings.reps.map((rep) => (
                      <option key={rep} value={rep}>
                        {rep}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
              </div>
              {taskError && (
                <p className="mt-1.5 text-xs text-rose-600">{taskError}</p>
              )}
            </form>

            {leadTasks.length === 0 ? (
              <p className="text-xs text-slate-500">
                No follow-up tasks scheduled for this lead yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-2xl border border-[#e8e7f5] bg-white">
                {leadTasks.map((task) => {
                  const isTaskOverdue =
                    !task.completed && isDateBefore(task.dueDate, today);
                  return (
                    <li
                      key={task.id}
                      className="flex items-start justify-between gap-3 p-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => toggleFollowUpTask(task.id)}
                          aria-label={
                            task.completed
                              ? `Reopen "${task.title}"`
                              : `Complete "${task.title}"`
                          }
                          className="mt-0.5 text-slate-400 hover:text-emerald-600"
                        >
                          {task.completed ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </button>
                        <div>
                          <p
                            className={`text-sm font-medium ${
                              task.completed
                                ? 'text-slate-400 line-through'
                                : 'text-navy-900'
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span>{task.owner}</span>
                            <span>•</span>
                            <span
                              className={
                                isTaskOverdue
                                  ? 'font-medium text-rose-600'
                                  : undefined
                              }
                            >
                              Due {formatDate(task.dueDate)} (
                              {formatRelativeDayLabel(task.dueDate, today)})
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <PriorityBadge priority={task.priority} />
                        <button
                          type="button"
                          onClick={() => deleteFollowUpTask(task.id)}
                          aria-label={`Delete task "${task.title}"`}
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
          </div>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmArchiveOpen}
        onClose={() => setConfirmArchiveOpen(false)}
        onConfirm={() => {
          toggleArchiveLead(lead.id, !lead.archived);
          onClose();
        }}
        title={lead.archived ? 'Restore archived lead?' : 'Archive lead?'}
        description={
          lead.archived
            ? `Restore "${lead.company}" back into your active pipeline and leads list?`
            : `Archive "${lead.company}"? Archived leads are hidden from active pipeline metrics until restored.`
        }
        confirmLabel={lead.archived ? 'Restore' : 'Archive Lead'}
        tone={lead.archived ? 'primary' : 'danger'}
      />
    </>
  );
}
