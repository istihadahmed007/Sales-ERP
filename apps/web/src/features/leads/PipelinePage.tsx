'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Kanban,
  Plus,
  UserCheck,
} from 'lucide-react';
import {
  LEAD_STAGES,
  type Lead,
  type LeadStage,
} from '@salesflow/shared-types';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { formatDate, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { isLeadOverdue, isLeadStalled } from '../automation/automationEngine';
import { QuoteEditorModal } from '../quotes/QuoteEditorModal';
import { useErp } from '../store/useErp';
import { LeadDetailDrawer } from './LeadDetailDrawer';
import { LeadFormModal } from './LeadFormModal';

const STAGE_ACCENTS: Record<LeadStage, string> = {
  New: 'border-t-lavender-500',
  Contacted: 'border-t-indigo-500',
  Qualified: 'border-t-violet-500',
  Proposal: 'border-t-amber-500',
  Negotiation: 'border-t-orange-500',
  Won: 'border-t-emerald-500',
  Lost: 'border-t-rose-500',
};

export function PipelinePage() {
  const { db, currency, timezone, moveLeadStage, convertLeadToCustomer } =
    useErp();

  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [defaultStage, setDefaultStage] = useState<LeadStage>('New');
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [quoteDraftTarget, setQuoteDraftTarget] = useState<{
    customerId: string;
    leadId: string;
  } | null>(null);

  const today = todayISO(new Date(), timezone);
  const stalledThreshold = db.settings.automation.stalledOpportunityDays;

  const activeLeads = useMemo(
    () =>
      db.leads.filter((l) => {
        if (l.archived) return false;
        if (ownerFilter !== 'ALL' && l.owner !== ownerFilter) return false;
        return true;
      }),
    [db.leads, ownerFilter],
  );

  const selectedLead = useMemo(
    () => db.leads.find((l) => l.id === selectedLeadId) ?? null,
    [db.leads, selectedLeadId],
  );

  const totalOpenPipeline = useMemo(
    () =>
      activeLeads
        .filter((l) => l.status !== 'Won' && l.status !== 'Lost')
        .reduce((s, l) => s + l.estimatedValue, 0),
    [activeLeads],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Pipeline"
        description={`Drag leads across deal stages or move via stage selector. Open pipeline: ${formatCurrency(totalOpenPipeline, currency)}.`}
        actions={
          <>
            <select
              aria-label="Filter pipeline by rep"
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">All Owners</option>
              {db.settings.reps.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setEditingLead(null);
                setDefaultStage('New');
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              New Opportunity
            </button>
          </>
        }
      />

      {activeLeads.length === 0 ? (
        <EmptyState
          icon={<Kanban className="h-5 w-5" />}
          title="No active pipeline opportunities"
          description="Add a sales lead or convert a contact to visualize your deal stages here."
          action={
            <button
              type="button"
              onClick={() => {
                setEditingLead(null);
                setDefaultStage('New');
                setFormOpen(true);
              }}
              className="rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
            >
              + New Opportunity
            </button>
          }
        />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {LEAD_STAGES.map((stage) => {
            const stageLeads = activeLeads.filter((l) => l.status === stage);
            const stageValue = stageLeads.reduce(
              (s, l) => s + l.estimatedValue,
              0,
            );
            const isDropTarget = dragOverStage === stage;

            return (
              <div
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverStage(stage);
                }}
                onDragLeave={() => setDragOverStage(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const id =
                    e.dataTransfer.getData('text/plain') || draggedLeadId;
                  if (id) void moveLeadStage(id, stage);
                  setDraggedLeadId(null);
                }}
                className={`flex w-76 shrink-0 flex-col rounded-2xl border border-t-4 bg-[#f5f5fc] p-3 transition ${
                  STAGE_ACCENTS[stage]
                } ${
                  isDropTarget
                    ? 'border-lavender-500 bg-lavender-50/40'
                    : 'border-[#e8e7f5]'
                }`}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div>
                    <h2 className="text-sm font-semibold text-navy-900">
                      {stage}
                    </h2>
                    <p className="text-xs font-medium text-slate-500 tabular-nums">
                      {stageLeads.length} deal{stageLeads.length === 1 ? '' : 's'}{' '}
                      • {formatCurrency(stageValue, currency)}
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
                    className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-navy-900"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-1 flex-col gap-2.5">
                  {stageLeads.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#deddf0] px-3 py-6 text-center text-xs text-slate-400">
                      Drop lead here
                    </div>
                  ) : (
                    stageLeads.map((lead) => {
                      const overdue = isLeadOverdue(lead, db.followUps, today);
                      const stalled = isLeadStalled(
                        lead,
                        stalledThreshold,
                        today,
                      );

                      return (
                        <div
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
                          className="cursor-grab rounded-xl border border-[#e8e7f5] bg-white p-3.5 shadow-2xs transition hover:border-[#c8c6ea] active:cursor-grabbing"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedLeadId(lead.id)}
                              className="text-left"
                            >
                              <p className="text-sm font-semibold text-navy-900 hover:text-lavender-700">
                                {lead.company}
                              </p>
                              <p className="text-xs text-slate-500">
                                {lead.name}
                              </p>
                            </button>
                            <span className="text-xs font-bold text-navy-900 tabular-nums">
                              {formatCurrency(lead.estimatedValue, currency)}
                            </span>
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span>{lead.owner}</span>
                            {lead.nextFollowUp && (
                              <span>• {formatDate(lead.nextFollowUp)}</span>
                            )}
                          </div>

                          {(overdue || stalled) && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {overdue && (
                                <Badge tone="rose">
                                  <AlertTriangle className="h-3 w-3" /> Overdue
                                </Badge>
                              )}
                              {stalled && (
                                <Badge tone="amber">
                                  <Clock className="h-3 w-3" /> Stalled
                                </Badge>
                              )}
                            </div>
                          )}

                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                            <select
                              aria-label={`Move ${lead.company} stage`}
                              value={lead.status}
                              onChange={(e) =>
                                void moveLeadStage(
                                  lead.id,
                                  e.target.value as LeadStage,
                                )
                              }
                              className="rounded border border-[#e8e7f5] bg-[#fafafe] px-1.5 py-0.5 text-[11px] text-slate-700"
                            >
                              {LEAD_STAGES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>

                            {stage === 'Won' && !lead.customerId && (
                              <button
                                type="button"
                                onClick={() =>
                                  void convertLeadToCustomer(lead.id)
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                              >
                                <UserCheck className="h-3 w-3" />
                                Convert
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <LeadFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingLead={editingLead}
        defaultStage={defaultStage}
      />

      <LeadDetailDrawer
        lead={selectedLead}
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLeadId(null)}
        onEdit={(l) => {
          setEditingLead(l);
          setFormOpen(true);
        }}
        onCreateQuote={(l) => {
          if (l.customerId) {
            setQuoteDraftTarget({ customerId: l.customerId, leadId: l.id });
          }
        }}
      />

      <QuoteEditorModal
        open={Boolean(quoteDraftTarget)}
        onClose={() => setQuoteDraftTarget(null)}
        prefillCustomerId={quoteDraftTarget?.customerId}
        prefillLeadId={quoteDraftTarget?.leadId}
      />
    </div>
  );
}
