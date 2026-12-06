import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  Plus,
  Search,
  Table2,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { PageHeader } from '../../components/ui/PageHeader';
import { LEAD_STAGES, type Lead, type LeadStage } from '../../types/erp';
import { formatDate, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import {
  getStalledDays,
  isLeadOverdue,
  isLeadStalled,
} from '../automation/automationEngine';
import { useErp } from '../store/useErp';
import { LeadDetailDrawer } from './LeadDetailDrawer';
import { LeadFormModal } from './LeadFormModal';

export function PipelinePage() {
  const { db, moveLeadStage } = useErp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [query, setQuery] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('ALL');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [defaultStage, setDefaultStage] = useState<LeadStage>('New');
  const [editingLead, setEditingLead] = useState<Lead | null>(null);

  const selectedLeadId = searchParams.get('leadId');

  const today = todayISO();
  const stalledThreshold = db.settings.automation.stalledOpportunityDays;

  const activeLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.leads.filter((lead) => {
      if (lead.archived) return false;
      if (ownerFilter !== 'ALL' && lead.owner !== ownerFilter) return false;
      if (onlyFlagged) {
        const flagged =
          isLeadOverdue(lead, db.followUps, today) ||
          isLeadStalled(lead, stalledThreshold, today);
        if (!flagged) return false;
      }
      if (q) {
        return (
          lead.company.toLowerCase().includes(q) ||
          lead.name.toLowerCase().includes(q) ||
          lead.notes.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    db.followUps,
    db.leads,
    onlyFlagged,
    ownerFilter,
    query,
    stalledThreshold,
    today,
  ]);

  const selectedLead = useMemo(
    () => db.leads.find((l) => l.id === selectedLeadId) ?? null,
    [db.leads, selectedLeadId],
  );

  const openLeadDrawer = (leadId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('leadId', leadId);
    setSearchParams(next, { replace: true });
  };

  const closeLeadDrawer = () => {
    if (searchParams.has('leadId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('leadId');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Pipeline"
        description="Drag cards or use stage controls to advance opportunities from New to Won."
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/leads')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Table2 className="h-4 w-4 text-slate-500" />
              Table View
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingLead(null);
                setDefaultStage('New');
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              New Opportunity
            </button>
          </>
        }
      />

      {/* Pipeline Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#e8e7f5] bg-white p-3.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter board cards..."
              aria-label="Filter pipeline opportunities"
              className="w-full rounded-lg border border-[#deddf0] py-1.5 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            aria-label="Filter pipeline by owner"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Owners</option>
            {db.settings.reps.map((rep) => (
              <option key={rep} value={rep}>
                {rep}
              </option>
            ))}
          </select>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyFlagged}
              onChange={(e) => setOnlyFlagged(e.target.checked)}
              className="h-4 w-4 rounded border-[#deddf0] text-lavender-700 focus:ring-blue-600"
            />
            Only overdue or stalled
          </label>
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          Showing {activeLeads.length} active opportunities
        </p>
      </div>

      {/* Horizontal Scrollable Kanban Board */}
      <div className="overflow-x-auto pb-3">
        <div className="grid min-w-[1260px] grid-cols-7 gap-3">
          {LEAD_STAGES.map((stage) => {
            const stageLeads = activeLeads.filter((l) => l.status === stage);
            const stageTotal = stageLeads.reduce(
              (sum, l) => sum + l.estimatedValue,
              0,
            );
            const isDropActive = dragOverStage === stage;

            return (
              <div
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverStage(stage);
                }}
                onDragLeave={() => {
                  if (dragOverStage === stage) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const id =
                    e.dataTransfer.getData('text/plain') || draggedLeadId;
                  if (id) {
                    moveLeadStage(id, stage);
                  }
                  setDraggedLeadId(null);
                }}
                className={`flex min-h-[460px] flex-col rounded-xl border p-2.5 transition ${
                  isDropActive
                    ? 'border-lavender-500 bg-lavender-50/60'
                    : 'border-[#e8e7f5] bg-slate-100/75'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                        {stage}
                      </h2>
                      <span className="rounded-full bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200 tabular-nums">
                        {stageLeads.length}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-slate-500 tabular-nums">
                      {formatCurrency(stageTotal)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLead(null);
                      setDefaultStage(stage);
                      setFormOpen(true);
                    }}
                    title={`Add lead in ${stage}`}
                    aria-label={`Add lead in ${stage}`}
                    className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-1 flex-col gap-2">
                  {stageLeads.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#deddf0]/80 p-3 text-center text-xs text-slate-400">
                      Drop opportunity here
                    </div>
                  ) : (
                    stageLeads.map((lead) => {
                      const overdue = isLeadOverdue(lead, db.followUps, today);
                      const stalled = isLeadStalled(
                        lead,
                        stalledThreshold,
                        today,
                      );
                      const stalledDays = getStalledDays(lead, today);
                      return (
                        <article
                          key={lead.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggedLeadId(lead.id);
                            e.dataTransfer.setData('text/plain', lead.id);
                          }}
                          onDragEnd={() => {
                            setDraggedLeadId(null);
                            setDragOverStage(null);
                          }}
                          className={`cursor-grab rounded-lg border bg-white p-3 shadow-2xs transition hover:border-[#deddf0] active:cursor-grabbing ${
                            overdue
                              ? 'border-rose-300'
                              : stalled
                                ? 'border-amber-300'
                                : 'border-[#e8e7f5]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => openLeadDrawer(lead.id)}
                            className="block w-full text-left"
                          >
                            <p className="text-sm font-semibold text-navy-900 hover:text-lavender-700">
                              {lead.company}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {lead.name}
                            </p>
                            <p className="mt-2 text-sm font-semibold text-navy-900 tabular-nums">
                              {formatCurrency(lead.estimatedValue)}
                            </p>
                          </button>

                          {(overdue || stalled) && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {overdue && (
                                <Badge tone="rose" className="text-[11px]">
                                  <Clock className="h-3 w-3" /> Overdue
                                </Badge>
                              )}
                              {stalled && (
                                <Badge tone="amber" className="text-[11px]">
                                  <AlertTriangle className="h-3 w-3" />{' '}
                                  {stalledDays}d stalled
                                </Badge>
                              )}
                            </div>
                          )}

                          <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                            <span className="truncate">{lead.owner}</span>
                            {lead.nextFollowUp && (
                              <span className="shrink-0 tabular-nums">
                                {formatDate(lead.nextFollowUp)}
                              </span>
                            )}
                          </div>

                          <div className="mt-2">
                            <select
                              aria-label={`Move ${lead.company} to stage`}
                              value={lead.status}
                              onChange={(e) =>
                                moveLeadStage(
                                  lead.id,
                                  e.target.value as LeadStage,
                                )
                              }
                              className="w-full rounded border border-[#e8e7f5] bg-[#fafafe] px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-lavender-500 focus:bg-white focus:outline-hidden"
                            >
                              {LEAD_STAGES.map((st) => (
                                <option key={st} value={st}>
                                  Move to: {st}
                                </option>
                              ))}
                            </select>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <LeadFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingLead={editingLead}
        defaultStage={defaultStage}
      />

      <LeadDetailDrawer
        lead={selectedLead}
        onClose={closeLeadDrawer}
        onEdit={(lead) => {
          setEditingLead(lead);
          setFormOpen(true);
        }}
      />
    </div>
  );
}
