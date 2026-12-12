'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  Clock,
  Mail,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  type Lead,
  type LeadStage,
} from '@salesflow/shared-types';
import { Badge, LeadStageBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { formatDate, formatRelativeDayLabel, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import {
  getStalledDays,
  isLeadOverdue,
  isLeadStalled,
} from '../automation/automationEngine';
import { QuoteEditorModal } from '../quotes/QuoteEditorModal';
import { useErp } from '../store/useErp';
import { LeadDetailDrawer } from './LeadDetailDrawer';
import { LeadFormModal } from './LeadFormModal';

const PAGE_SIZE = 10;

export function LeadsPage() {
  const { db, currency, timezone, moveLeadStage, openEmailComposer } = useErp();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [sortBy, setSortBy] = useState<'updated' | 'value' | 'followup'>(
    'followup',
  );
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(() =>
    searchParams.get('leadId'),
  );
  const [quoteDraftTarget, setQuoteDraftTarget] = useState<{
    customerId: string;
    leadId: string;
  } | null>(null);

  const paramLeadId = searchParams.get('leadId');
  const paramNew = searchParams.get('new');
  useEffect(() => {
    if (paramLeadId) {
      setSelectedLeadId(paramLeadId);
    }
  }, [paramLeadId]);

  useEffect(() => {
    if (paramNew === '1') {
      setEditingLead(null);
      setFormOpen(true);
    }
  }, [paramNew]);

  const today = todayISO(new Date(), timezone);
  const stalledThreshold = db.settings.automation.stalledOpportunityDays;

  const selectedLead = useMemo(
    () => db.leads.find((l) => l.id === selectedLeadId) ?? null,
    [db.leads, selectedLeadId],
  );

  const filteredLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = db.leads.filter((lead) => {
      if (lead.archived !== showArchived) return false;
      if (stageFilter !== 'ALL' && lead.status !== stageFilter) return false;
      if (sourceFilter !== 'ALL' && lead.source !== sourceFilter) return false;
      if (ownerFilter !== 'ALL' && lead.owner !== ownerFilter) return false;

      if (onlyFlagged) {
        const overdue = isLeadOverdue(lead, db.followUps, today);
        const stalled = isLeadStalled(lead, stalledThreshold, today);
        if (!overdue && !stalled) return false;
      }

      if (q) {
        return (
          lead.company.toLowerCase().includes(q) ||
          lead.name.toLowerCase().includes(q) ||
          lead.email.toLowerCase().includes(q) ||
          lead.phone.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'value') return b.estimatedValue - a.estimatedValue;
      if (sortBy === 'followup') {
        const aDate = a.nextFollowUp || '9999-12-31';
        const bDate = b.nextFollowUp || '9999-12-31';
        return aDate.localeCompare(bDate);
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [
    db.followUps,
    db.leads,
    onlyFlagged,
    ownerFilter,
    query,
    showArchived,
    sortBy,
    sourceFilter,
    stageFilter,
    stalledThreshold,
    today,
  ]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredLeads.length / PAGE_SIZE)),
  );
  const paginatedLeads = filteredLeads.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Leads"
        description="Track inbound inquiries, assign reps, schedule follow-ups, and convert qualified accounts."
        actions={
          <>
            <Link
              href="/pipeline"
              className="rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              Pipeline Board
            </Link>
            <button
              type="button"
              onClick={() => {
                setEditingLead(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              Add Lead
            </button>
          </>
        }
      />

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#e8e7f5] bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search company, contact, email..."
            className="w-full rounded-lg border border-[#deddf0] py-1.5 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>

        <select
          aria-label="Filter by stage"
          value={stageFilter}
          onChange={(e) => {
            setStageFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="ALL">All Stages</option>
          {LEAD_STAGES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by source"
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="ALL">All Sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by rep"
          value={ownerFilter}
          onChange={(e) => {
            setOwnerFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="ALL">All Owners</option>
          {db.settings.reps.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort leads"
          value={sortBy}
          onChange={(e) =>
            setSortBy(e.target.value as 'updated' | 'value' | 'followup')
          }
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="followup">Sort: Next Follow-Up</option>
          <option value="value">Sort: Deal Value</option>
          <option value="updated">Sort: Recently Updated</option>
        </select>

        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs sm:col-span-2 lg:col-span-6">
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyFlagged}
              onChange={(e) => {
                setOnlyFlagged(e.target.checked);
                setPage(1);
              }}
              className="rounded border-[#deddf0] text-lavender-700"
            />
            Only Overdue / Inactive Leads
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                setPage(1);
              }}
              className="rounded border-[#deddf0] text-lavender-700"
            />
            <Archive className="h-3.5 w-3.5 text-slate-400" />
            Show Archived
          </label>
          <span className="ml-auto text-slate-500 tabular-nums">
            {filteredLeads.length} lead{filteredLeads.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {filteredLeads.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={db.leads.length === 0 ? 'No sales leads yet' : 'No leads match your filters'}
          description={
            db.leads.length === 0
              ? 'Create your first lead or convert an imported contact from the Contacts module.'
              : 'Try adjusting your search query, stage filter, or archive toggle.'
          }
          action={
            db.leads.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setEditingLead(null);
                  setFormOpen(true);
                }}
                className="rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
              >
                + Add First Lead
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStageFilter('ALL');
                  setSourceFilter('ALL');
                  setOwnerFilter('ALL');
                  setOnlyFlagged(false);
                  setShowArchived(false);
                }}
                className="rounded-lg border border-[#deddf0] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                Reset Filters
              </button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold tracking-wider text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Company &amp; Contact</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3 text-right">Est. Value</th>
                  <th className="px-4 py-3">Next Follow-Up</th>
                  <th className="px-4 py-3">Flags</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedLeads.map((lead) => {
                  const overdue = isLeadOverdue(lead, db.followUps, today);
                  const stalled = isLeadStalled(lead, stalledThreshold, today);
                  const stalledDays = getStalledDays(lead, today);
                  return (
                    <tr
                      key={lead.id}
                      className="transition hover:bg-[#fafafe]"
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedLeadId(lead.id)}
                          className="text-left"
                        >
                          <p className="font-semibold text-navy-900 hover:text-lavender-700">
                            {lead.company}
                          </p>
                          <p className="text-xs text-slate-500">
                            {lead.name}
                            {lead.email && ` • ${lead.email}`}
                          </p>
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <select
                          aria-label={`Change stage for ${lead.company}`}
                          value={lead.status}
                          onChange={(e) =>
                            void moveLeadStage(
                              lead.id,
                              e.target.value as LeadStage,
                            )
                          }
                          className="rounded-lg border border-transparent bg-transparent py-0.5 text-xs font-medium hover:border-[#deddf0] focus:border-lavender-500 focus:outline-hidden"
                        >
                          {LEAD_STAGES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <div className="mt-1">
                          <LeadStageBadge stage={lead.status} />
                        </div>
                      </td>

                      <td className="px-4 py-3 text-slate-700">{lead.owner}</td>

                      <td className="px-4 py-3 text-right font-medium text-navy-900 tabular-nums">
                        {formatCurrency(lead.estimatedValue, currency)}
                      </td>

                      <td className="px-4 py-3 text-xs tabular-nums">
                        {lead.nextFollowUp ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {formatDate(lead.nextFollowUp)}
                            </p>
                            <p
                              className={
                                overdue
                                  ? 'font-medium text-rose-600'
                                  : 'text-slate-500'
                              }
                            >
                              {formatRelativeDayLabel(lead.nextFollowUp, today)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Unscheduled</span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {overdue && (
                            <Badge tone="rose">
                              <AlertTriangle className="h-3 w-3" /> Overdue
                            </Badge>
                          )}
                          {stalled && (
                            <Badge tone="amber">
                              <Clock className="h-3 w-3" /> {stalledDays}d
                            </Badge>
                          )}
                          {!overdue && !stalled && (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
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
                              title="Send email"
                              className="rounded-lg border border-[#e8e7f5] bg-white p-1.5 text-lavender-700 hover:bg-lavender-50"
                            >
                              <Mail className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedLeadId(lead.id)}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLead(lead);
                              setFormOpen(true);
                            }}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={filteredLeads.length}
            onPageChange={setPage}
          />
        </div>
      )}

      <LeadFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingLead={editingLead}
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
