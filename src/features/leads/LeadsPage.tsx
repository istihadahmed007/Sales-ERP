import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Clock,
  Kanban,
  ListFilter,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { Badge, LeadStageBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmDialog } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { LEAD_SOURCES, LEAD_STAGES, type Lead, type LeadStage } from '../../types/erp';
import { formatDate, formatRelativeDayLabel, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import {
  getStalledDays,
  isLeadOverdue,
  isLeadStalled,
} from '../automation/automationEngine';
import { useErp } from '../store/useErp';
import { LeadDetailDrawer } from './LeadDetailDrawer';
import { LeadFormModal } from './LeadFormModal';

export function LeadsPage() {
  const { db, moveLeadStage, toggleArchiveLead } = useErp();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<string>(
    searchParams.get('stage') ?? 'ALL',
  );
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [healthFilter, setHealthFilter] = useState<
    'ALL' | 'OVERDUE' | 'STALLED'
  >('ALL');
  const [archiveFilter, setArchiveFilter] = useState<
    'ACTIVE' | 'ARCHIVED' | 'ALL'
  >('ACTIVE');

  const [formOpen, setFormOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Lead | null>(null);

  const selectedLeadId = searchParams.get('leadId');

  const today = todayISO();
  const stalledThreshold = db.settings.automation.stalledOpportunityDays;

  const filteredLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.leads
      .filter((lead) => {
        if (archiveFilter === 'ACTIVE' && lead.archived) return false;
        if (archiveFilter === 'ARCHIVED' && !lead.archived) return false;
        if (stageFilter !== 'ALL' && lead.status !== stageFilter) return false;
        if (ownerFilter !== 'ALL' && lead.owner !== ownerFilter) return false;
        if (sourceFilter !== 'ALL' && lead.source !== sourceFilter) return false;

        if (
          healthFilter === 'OVERDUE' &&
          !isLeadOverdue(lead, db.followUps, today)
        ) {
          return false;
        }
        if (
          healthFilter === 'STALLED' &&
          !isLeadStalled(lead, stalledThreshold, today)
        ) {
          return false;
        }

        if (q) {
          return (
            lead.name.toLowerCase().includes(q) ||
            lead.company.toLowerCase().includes(q) ||
            lead.email.toLowerCase().includes(q) ||
            lead.phone.toLowerCase().includes(q) ||
            lead.notes.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [
    archiveFilter,
    db.followUps,
    db.leads,
    healthFilter,
    ownerFilter,
    query,
    sourceFilter,
    stageFilter,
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
        title="Leads"
        description="Manage wholesale inquiries, overdue follow-ups, stalled opportunities, and pipeline stages."
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/pipeline')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Kanban className="h-4 w-4 text-slate-500" />
              Board View
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingLead(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              New Lead
            </button>
          </>
        }
      />

      {/* Search & Filters */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, company, email, notes..."
              aria-label="Search leads"
              className="w-full rounded-lg border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            aria-label="Filter by stage"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Stages</option>
            {LEAD_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            aria-label="Filter by owner"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Owners</option>
            {db.settings.reps.map((rep) => (
              <option key={rep} value={rep}>
                {rep}
              </option>
            ))}
          </select>

          <select
            value={healthFilter}
            onChange={(e) =>
              setHealthFilter(e.target.value as 'ALL' | 'OVERDUE' | 'STALLED')
            }
            aria-label="Filter by automation flag"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Health States</option>
            <option value="OVERDUE">Overdue Follow-ups</option>
            <option value="STALLED">
              Stalled (&ge; {stalledThreshold}d)
            </option>
          </select>

          <div className="flex gap-2">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by source"
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="ALL">All Sources</option>
              {LEAD_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
            <select
              value={archiveFilter}
              onChange={(e) =>
                setArchiveFilter(
                  e.target.value as 'ACTIVE' | 'ARCHIVED' | 'ALL',
                )
              }
              aria-label="Filter archived leads"
              className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
              <option value="ALL">All</option>
            </select>
          </div>
        </div>
      </div>

      {/* Leads Table */}
      {filteredLeads.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No leads match your filters"
          description="Try clearing search or filter criteria, or add a new wholesale lead."
          action={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStageFilter('ALL');
                  setOwnerFilter('ALL');
                  setSourceFilter('ALL');
                  setHealthFilter('ALL');
                  setArchiveFilter('ACTIVE');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                <ListFilter className="h-4 w-4" />
                Reset Filters
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingLead(null);
                  setFormOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-lavender-700"
              >
                <Plus className="h-4 w-4" />
                New Lead
              </button>
            </div>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Company & Contact</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Est. Value</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Next Follow-Up</th>
                  <th className="px-4 py-3">Flags</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeads.map((lead) => {
                  const overdue = isLeadOverdue(lead, db.followUps, today);
                  const stalled = isLeadStalled(lead, stalledThreshold, today);
                  const stalledDays = getStalledDays(lead, today);
                  return (
                    <tr
                      key={lead.id}
                      className={`transition hover:bg-lavender-50/40 ${
                        overdue
                          ? 'bg-rose-50/30'
                          : stalled
                            ? 'bg-amber-50/25'
                            : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openLeadDrawer(lead.id)}
                          className="text-left group"
                        >
                          <p className="font-semibold text-navy-900 group-hover:text-lavender-700">
                            {lead.company}
                          </p>
                          <p className="text-xs text-slate-500">
                            {lead.name} • {lead.source}
                          </p>
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <LeadStageBadge stage={lead.status} />
                          <select
                            value={lead.status}
                            aria-label={`Change stage for ${lead.company}`}
                            onChange={(e) =>
                              moveLeadStage(lead.id, e.target.value as LeadStage)
                            }
                            className="rounded border border-[#e8e7f5] bg-white px-1.5 py-1 text-xs text-slate-600 focus:border-lavender-500 focus:outline-hidden"
                          >
                            {LEAD_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-navy-900 tabular-nums">
                        {formatCurrency(lead.estimatedValue)}
                      </td>

                      <td className="px-4 py-3 text-slate-700">{lead.owner}</td>

                      <td className="px-4 py-3 text-xs tabular-nums">
                        {lead.nextFollowUp ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {formatDate(lead.nextFollowUp)}
                            </p>
                            <p
                              className={
                                overdue ? 'font-medium text-rose-600' : 'text-slate-500'
                              }
                            >
                              {formatRelativeDayLabel(lead.nextFollowUp, today)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Not set</span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {lead.archived && <Badge tone="slate">Archived</Badge>}
                          {overdue && (
                            <Badge tone="rose">
                              <Clock className="h-3 w-3" /> Overdue
                            </Badge>
                          )}
                          {stalled && (
                            <Badge tone="amber">
                              <AlertTriangle className="h-3 w-3" /> {stalledDays}d stalled
                            </Badge>
                          )}
                          {!lead.archived && !overdue && !stalled && (
                            <span className="text-xs text-slate-400">On track</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openLeadDrawer(lead.id)}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => setArchiveTarget(lead)}
                            title={lead.archived ? 'Restore lead' : 'Archive lead'}
                            aria-label={
                              lead.archived
                                ? `Restore ${lead.company}`
                                : `Archive ${lead.company}`
                            }
                            className="rounded-lg border border-[#e8e7f5] bg-white p-1.5 text-slate-500 hover:bg-[#fafafe] hover:text-slate-800"
                          >
                            {lead.archived ? (
                              <ArchiveRestore className="h-3.5 w-3.5" />
                            ) : (
                              <Archive className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <LeadFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingLead={editingLead}
      />

      <LeadDetailDrawer
        lead={selectedLead}
        onClose={closeLeadDrawer}
        onEdit={(lead) => {
          setEditingLead(lead);
          setFormOpen(true);
        }}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) {
            toggleArchiveLead(archiveTarget.id, !archiveTarget.archived);
          }
        }}
        title={archiveTarget?.archived ? 'Restore lead?' : 'Archive lead?'}
        description={
          archiveTarget?.archived
            ? `Restore "${archiveTarget.company}" back into active leads?`
            : `Archive "${archiveTarget?.company}"? It will remain saved and can be restored anytime.`
        }
        confirmLabel={archiveTarget?.archived ? 'Restore' : 'Archive'}
        tone={archiveTarget?.archived ? 'primary' : 'danger'}
      />
    </div>
  );
}
