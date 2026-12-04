'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Kanban,
  Paperclip,
  PhoneCall,
  Plus,
  Table2,
  Upload,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  CompanyRecord,
  CrmBoardResponse,
  CrmLead,
  CrmLeadSource,
  CrmLostReason,
  CrmParty,
  CrmPipeline,
  downloadAttachmentBlob,
  TenantMemberRecord,
} from '@/lib/crm-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companies: CompanyRecord[];
  selectedCompanyId: string;
  leads: CrmLead[];
  board: CrmBoardResponse | null;
  pipelines: CrmPipeline[];
  selectedPipelineId: string;
  onSelectPipeline: (pipelineId: string) => void;
  sources: CrmLeadSource[];
  lostReasons: CrmLostReason[];
  parties: CrmParty[];
  members: TenantMemberRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

interface DuplicateCheckResult {
  hasDuplicates: boolean;
  duplicateLeads: Array<{ id: string; code: string; title: string; fullName: string; email: string | null }>;
  duplicateParties: Array<{ id: string; code: string; name: string; partyType: string }>;
}

export function CrmLeadsTab({
  accessToken,
  tenantId,
  companies,
  selectedCompanyId,
  leads,
  board,
  pipelines,
  selectedPipelineId,
  onSelectPipeline,
  sources,
  lostReasons,
  parties,
  members,
  onRefresh,
  onNotify,
}: Props) {
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');

  // Create Lead + Duplicate Check
  const [showCreate, setShowCreate] = useState(false);
  const [companyId, setCompanyId] = useState(selectedCompanyId || companies[0]?.id || '');
  const [title, setTitle] = useState('');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [expectedValue, setExpectedValue] = useState('0');
  const [duplicateHandling, setDuplicateHandling] = useState<'REJECT' | 'FLAG' | 'SKIP'>('REJECT');
  const [duplicateReport, setDuplicateReport] = useState<DuplicateCheckResult | null>(null);
  const [savingLead, setSavingLead] = useState(false);

  // Import Modal
  const [showImport, setShowImport] = useState(false);
  const [importCompanyId, setImportCompanyId] = useState(selectedCompanyId || companies[0]?.id || '');
  const [importStrategy, setImportStrategy] = useState<'SKIP' | 'FLAG'>('SKIP');
  const [csvContent, setCsvContent] = useState(
    'title,fullName,companyName,email,phone,sourceKey,expectedValue\nRetail POS Upgrade,Sara Khan,Metro Mart,sara@metromart.example,+14155550101,WEBSITE_FORM,18500\nCorporate Retreat Package,David Chen,BlueSky Tech,dchen@bluesky.example,+14155550102,TRAVEL_OTA,24000',
  );
  const [importSummary, setImportSummary] = useState<{
    createdCount: number;
    skippedCount: number;
    flaggedCount: number;
    errorCount: number;
  } | null>(null);

  // Selected Lead Detail Drawer
  const [activeLead, setActiveLead] = useState<CrmLead | null>(null);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);

  // Detail actions state
  const [assignUserId, setAssignUserId] = useState('');
  const [lostReasonId, setLostReasonId] = useState('');
  const [lostNotes, setLostNotes] = useState('');
  const [convertType, setConvertType] = useState<'CUSTOMER' | 'SUPPLIER' | 'BOTH'>('CUSTOMER');
  const [existingPartyId, setExistingPartyId] = useState('');
  const [createOnboardingTask, setCreateOnboardingTask] = useState(true);

  // Call / Meeting / Follow-up / Note forms
  const [actType, setActType] = useState<'CALL' | 'MEETING' | 'EMAIL' | 'NOTE'>('CALL');
  const [actSubject, setActSubject] = useState('');
  const [actBody, setActBody] = useState('');
  const [callDir, setCallDir] = useState<'OUTBOUND' | 'INBOUND'>('OUTBOUND');
  const [callOutcome, setCallOutcome] = useState<'CONNECTED' | 'NO_ANSWER' | 'VOICEMAIL' | 'CALLBACK_REQUESTED'>('CONNECTED');
  const [callDuration, setCallDuration] = useState('15');
  const [meetingLocation, setMeetingLocation] = useState('');
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpDue, setFollowUpDue] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  const [noteText, setNoteText] = useState('');
  const [notePinned, setNotePinned] = useState(false);

  async function openLeadDetail(leadId: string) {
    try {
      const detail = await apiRequest<CrmLead>(
        accessToken,
        `/tenants/${tenantId}/crm/leads/${leadId}`,
      );
      setActiveLead(detail);
      setAssignUserId(detail.ownerUserId ?? '');
      setLostReasonId(lostReasons[0]?.id ?? '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load lead details', 'err');
    }
  }

  async function handleCheckDuplicates() {
    const targetCompanyId = companyId || selectedCompanyId || companies[0]?.id;
    if (!targetCompanyId) {
      onNotify('Select a company first.', 'err');
      return;
    }
    try {
      const res = await apiRequest<DuplicateCheckResult>(
        accessToken,
        `/tenants/${tenantId}/crm/leads/check-duplicates`,
        {
          method: 'POST',
          body: JSON.stringify({
            companyId: targetCompanyId,
            email: email || undefined,
            phone: phone || undefined,
            fullName: fullName || undefined,
            companyName: companyName || undefined,
          }),
        },
      );
      setDuplicateReport(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate check failed', 'err');
    }
  }

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    const targetCompanyId = companyId || selectedCompanyId || companies[0]?.id;
    if (!targetCompanyId) {
      onNotify('Provision a company first before creating leads.', 'err');
      return;
    }
    setSavingLead(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/leads`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: targetCompanyId,
          pipelineId: selectedPipelineId || undefined,
          title,
          fullName,
          companyName: companyName || undefined,
          email: email || undefined,
          phone: phone || undefined,
          sourceId: sourceId || undefined,
          expectedValue: Number(expectedValue) || 0,
          duplicateHandling,
        }),
      });
      setTitle('');
      setFullName('');
      setCompanyName('');
      setEmail('');
      setPhone('');
      setExpectedValue('0');
      setDuplicateReport(null);
      setShowCreate(false);
      onNotify('Lead created successfully');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create lead', 'err');
    } finally {
      setSavingLead(false);
    }
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    const targetCompanyId = importCompanyId || selectedCompanyId || companies[0]?.id;
    if (!targetCompanyId) {
      onNotify('Select a company to import leads into.', 'err');
      return;
    }
    try {
      const result = await apiRequest<{
        batch: { createdCount: number; skippedCount: number; flaggedCount: number; errorCount: number };
      }>(accessToken, `/tenants/${tenantId}/crm/leads/import`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: targetCompanyId,
          pipelineId: selectedPipelineId || undefined,
          fileName: 'crm-import.csv',
          duplicateStrategy: importStrategy,
          csvContent,
        }),
      });
      setImportSummary(result.batch);
      onNotify(`Imported ${result.batch.createdCount} leads`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk lead import failed', 'err');
    }
  }

  async function handleMoveStage(leadId: string, stageId: string) {
    const stage = board?.pipeline.stages.find((s) => s.id === stageId);
    if (stage?.stageType === 'WON') {
      await openLeadDetail(leadId);
      onNotify('Use Convert Lead in the detail drawer to complete Won conversion.', 'ok');
      return;
    }
    if (stage?.stageType === 'LOST') {
      await openLeadDetail(leadId);
      onNotify('Select a Lost Reason in the detail drawer to mark a lead Lost.', 'ok');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/leads/${leadId}/stage`, {
        method: 'POST',
        body: JSON.stringify({ stageId }),
      });
      onNotify('Pipeline stage updated');
      await onRefresh();
      if (activeLead?.id === leadId) await openLeadDetail(leadId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to move stage', 'err');
    }
  }

  async function handleAssignLead() {
    if (!activeLead || !assignUserId) return;
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/leads/${activeLead.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ ownerUserId: assignUserId }),
      });
      onNotify('Lead ownership reassigned');
      await openLeadDetail(activeLead.id);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Assignment failed', 'err');
    }
  }

  async function handleMarkLost() {
    if (!activeLead || !lostReasonId) {
      onNotify('Choose a lost reason first.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/leads/${activeLead.id}/lost`, {
        method: 'POST',
        body: JSON.stringify({ lostReasonId, lostNotes: lostNotes || undefined }),
      });
      setLostNotes('');
      onNotify('Lead marked as Lost');
      await openLeadDetail(activeLead.id);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to mark lead lost', 'err');
    }
  }

  async function handleConvertLead() {
    if (!activeLead) return;
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/leads/${activeLead.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({
          partyType: convertType,
          existingPartyId: existingPartyId || undefined,
          createOnboardingFollowUp: createOnboardingTask,
        }),
      });
      onNotify('Lead converted into master Customer/Supplier record');
      await openLeadDetail(activeLead.id);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Conversion failed', 'err');
    }
  }

  async function handleLogActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLead || !actSubject.trim()) return;
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/activities`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: activeLead.companyId,
          leadId: activeLead.id,
          activityType: actType,
          subject: actSubject,
          body: actBody || undefined,
          ...(actType === 'CALL'
            ? {
                direction: callDir,
                callOutcome,
                durationMinutes: Number(callDuration) || 0,
              }
            : {}),
          ...(actType === 'MEETING' && meetingLocation ? { meetingLocation } : {}),
        }),
      });
      setActSubject('');
      setActBody('');
      onNotify(`Logged ${actType.toLowerCase()} record`);
      await openLeadDetail(activeLead.id);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to log activity', 'err');
    }
  }

  async function handleScheduleFollowUp(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLead || !followUpTitle.trim()) return;
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: activeLead.companyId,
          leadId: activeLead.id,
          title: followUpTitle,
          taskType: 'FOLLOW_UP',
          priority: 'HIGH',
          dueAt: new Date(followUpDue).toISOString(),
          assignedToUserId: activeLead.ownerUserId || undefined,
        }),
      });
      setFollowUpTitle('');
      onNotify('Follow-up scheduled');
      await openLeadDetail(activeLead.id);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to schedule follow-up', 'err');
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLead || !noteText.trim()) return;
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/notes`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: activeLead.companyId,
          leadId: activeLead.id,
          content: noteText,
          isPinned: notePinned,
        }),
      });
      setNoteText('');
      setNotePinned(false);
      await openLeadDetail(activeLead.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save note', 'err');
    }
  }

  async function handleUploadAttachment(file: File | null) {
    if (!activeLead || !file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = String(reader.result || '');
      const base64 = raw.includes(',') ? raw.split(',')[1]! : raw;
      try {
        await apiRequest(accessToken, `/tenants/${tenantId}/crm/attachments`, {
          method: 'POST',
          body: JSON.stringify({
            companyId: activeLead.companyId,
            leadId: activeLead.id,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            contentBase64: base64,
          }),
        });
        onNotify(`Attached ${file.name}`);
        await openLeadDetail(activeLead.id);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Attachment failed', 'err');
      }
    };
    reader.readAsDataURL(file);
  }

  const filteredLeads = leads.filter((lead) => {
    if (statusFilter && lead.status !== statusFilter) return false;
    if (sourceFilter && lead.sourceId !== sourceFilter) return false;
    if (ownerFilter && lead.ownerUserId !== ownerFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        lead.code.toLowerCase().includes(q) ||
        lead.title.toLowerCase().includes(q) ||
        lead.fullName.toLowerCase().includes(q) ||
        (lead.companyName ?? '').toLowerCase().includes(q) ||
        (lead.email ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeLeadMatchesFilters = (lead: CrmLead) => filteredLeads.some((f) => f.id === lead.id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                viewMode === 'kanban' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              <span>Kanban</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                viewMode === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
          </div>

          <select
            value={selectedPipelineId}
            onChange={(e) => onSelectPipeline(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
          >
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.vertical})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="NEW">New</option>
            <option value="CONTACTED">Contacted</option>
            <option value="QUALIFIED">Qualified</option>
            <option value="CONVERTED">Converted</option>
            <option value="LOST">Lost</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Sources</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Salespersons</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user.displayName}
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Search leads..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Lead</span>
          </button>
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateLead}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-900">Create Lead &amp; Check Duplicates</h4>
            <button
              type="button"
              onClick={() => void handleCheckDuplicates()}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
            >
              Run Duplicate Scan
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={companyId || selectedCompanyId || companies[0]?.id || ''}
              onChange={(e) => setCompanyId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              required
            >
              <option value="">Select company...</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName} ({c.code})
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Opportunity Title *"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              required
            />
            <input
              type="text"
              placeholder="Contact Full Name *"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              required
            />
            <input
              type="text"
              placeholder="Organization / Company"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Lead Source...</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Expected Value"
              value={expectedValue}
              onChange={(e) => setExpectedValue(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={duplicateHandling}
              onChange={(e) =>
                setDuplicateHandling(e.target.value as 'REJECT' | 'FLAG' | 'SKIP')
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="REJECT">On Duplicate: Reject</option>
              <option value="FLAG">On Duplicate: Flag &amp; Create</option>
              <option value="SKIP">On Duplicate: Skip</option>
            </select>
          </div>

          {duplicateReport && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                duplicateReport.hasDuplicates
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {duplicateReport.hasDuplicates ? (
                <div className="space-y-1">
                  <p className="font-semibold">
                    Potential duplicates found ({duplicateReport.duplicateLeads.length} leads,{' '}
                    {duplicateReport.duplicateParties.length} customers/suppliers):
                  </p>
                  {duplicateReport.duplicateLeads.map((dl) => (
                    <p key={dl.id}>
                      Lead {dl.code}: {dl.fullName} ({dl.email || 'no email'})
                    </p>
                  ))}
                  {duplicateReport.duplicateParties.map((dp) => (
                    <p key={dp.id}>
                      {dp.partyType} {dp.code}: {dp.name}
                    </p>
                  ))}
                </div>
              ) : (
                <p>No duplicate leads or existing master records detected.</p>
              )}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={savingLead}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {savingLead ? 'Creating...' : 'Save Lead'}
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-600"
            >
              Close
            </button>
          </div>
        </form>
      )}

      {showImport && (
        <form
          onSubmit={handleImportCsv}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900">Bulk CSV Lead Import</h4>
            <div className="flex gap-2">
              <select
                value={importCompanyId || selectedCompanyId || companies[0]?.id || ''}
                onChange={(e) => setImportCompanyId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </select>
              <select
                value={importStrategy}
                onChange={(e) => setImportStrategy(e.target.value as 'SKIP' | 'FLAG')}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              >
                <option value="SKIP">Skip Duplicates</option>
                <option value="FLAG">Flag Duplicates</option>
              </select>
            </div>
          </div>
          <textarea
            rows={5}
            value={csvContent}
            onChange={(e) => setCsvContent(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
          />
          {importSummary && (
            <p className="text-xs text-teal-800">
              Batch complete: Created {importSummary.createdCount}, Skipped{' '}
              {importSummary.skippedCount}, Flagged {importSummary.flaggedCount}, Errors{' '}
              {importSummary.errorCount}.
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white"
            >
              Run Bulk Import
            </button>
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-600"
            >
              Close
            </button>
          </div>
        </form>
      )}

      {viewMode === 'kanban' && board ? (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {board.columns.map((col) => {
            const visibleLeads = col.leads.filter(activeLeadMatchesFilters);
            return (
              <div
                key={col.stage.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedLeadId) {
                    void handleMoveStage(draggedLeadId, col.stage.id);
                    setDraggedLeadId(null);
                  }
                }}
                className="w-72 shrink-0 rounded-xl border border-slate-200 bg-slate-100/70 p-3"
              >
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: col.stage.color || '#0f766e' }}
                    />
                    <span className="text-xs font-semibold text-slate-900">{col.stage.name}</span>
                  </div>
                  <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600">
                    {visibleLeads.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {visibleLeads.map((lead) => (
                    <div
                      key={lead.id}
                      draggable={lead.status !== 'CONVERTED'}
                      onDragStart={() => setDraggedLeadId(lead.id)}
                      onClick={() => void openLeadDetail(lead.id)}
                      className={`cursor-pointer rounded-lg border bg-white p-3 shadow-xs transition hover:border-teal-600 ${
                        activeLead?.id === lead.id ? 'border-teal-700 ring-1 ring-teal-700' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                        <span>{lead.code}</span>
                        <span>${Number(lead.expectedValue ?? 0).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-900">{lead.title}</p>
                      <p className="text-xs text-slate-600">
                        {lead.fullName}
                        {lead.companyName ? ` · ${lead.companyName}` : ''}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                        <span>{lead.owner?.displayName ?? 'Unassigned'}</span>
                        {lead.isDuplicateFlagged && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
                            <AlertTriangle className="h-2.5 w-2.5" /> Dup
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                  {visibleLeads.length === 0 && (
                    <p className="py-6 text-center text-[11px] text-slate-400">Drop lead here</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Lead</th>
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium">Stage / Status</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 font-medium">Expected Value</th>
                <th className="px-4 py-3 font-medium">Next Follow-Up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLeads.map((lead) => (
                <tr
                  key={lead.id}
                  onClick={() => void openLeadDetail(lead.id)}
                  className="cursor-pointer hover:bg-slate-50"
                >
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{lead.title}</p>
                    <p className="font-mono text-[11px] text-slate-500">{lead.code}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <p>{lead.fullName}</p>
                    <p className="text-[11px]">{lead.email || lead.phone || '—'}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium">
                      {lead.stage?.name ?? lead.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{lead.source?.name ?? 'Direct'}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {lead.owner?.displayName ?? 'Unassigned'}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    ${Number(lead.expectedValue ?? 0).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {lead.nextFollowUpAt
                      ? new Date(lead.nextFollowUpAt).toLocaleDateString()
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeLead && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-teal-700">
                <span>{activeLead.code}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                  {activeLead.status}
                </span>
                {activeLead.convertedParty && (
                  <span className="rounded bg-emerald-100 px-2 py-0.5 text-emerald-800">
                    Converted: {activeLead.convertedParty.code} ({activeLead.convertedParty.name})
                  </span>
                )}
                {activeLead.lostReason && (
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-rose-800">
                    Lost: {activeLead.lostReason.name}
                  </span>
                )}
              </div>
              <h4 className="mt-1 text-base font-semibold text-slate-900">{activeLead.title}</h4>
              <p className="text-xs text-slate-600">
                {activeLead.fullName} · {activeLead.companyName || 'Individual'} ·{' '}
                {activeLead.email || 'no email'} · {activeLead.phone || 'no phone'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveLead(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Close Inspector
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-3 rounded-lg bg-slate-50 p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                <UserPlus className="h-3.5 w-3.5 text-teal-700" />
                <span>Assignment &amp; Stage</span>
              </p>
              <div className="flex gap-2">
                <select
                  value={assignUserId}
                  onChange={(e) => setAssignUserId(e.target.value)}
                  className="flex-1 rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="">Select salesperson...</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.user.displayName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleAssignLead()}
                  className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white"
                >
                  Assign
                </button>
              </div>
              {activeLead.pipeline && activeLead.status !== 'CONVERTED' && (
                <select
                  value={activeLead.stageId}
                  onChange={(e) => void handleMoveStage(activeLead.id, e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {activeLead.pipeline.stages.map((st) => (
                    <option key={st.id} value={st.id}>
                      Stage: {st.name} ({st.probability}%)
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-3 rounded-lg bg-slate-50 p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                <ArrowRightLeft className="h-3.5 w-3.5 text-emerald-700" />
                <span>Lead Conversion</span>
              </p>
              {activeLead.status === 'CONVERTED' ? (
                <p className="text-emerald-800 font-medium">
                  Converted to {activeLead.convertedParty?.name} ({activeLead.convertedParty?.code})
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={convertType}
                      onChange={(e) =>
                        setConvertType(e.target.value as 'CUSTOMER' | 'SUPPLIER' | 'BOTH')
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="CUSTOMER">New Customer</option>
                      <option value="SUPPLIER">New Supplier</option>
                      <option value="BOTH">Customer &amp; Supplier</option>
                    </select>
                    <select
                      value={existingPartyId}
                      onChange={(e) => setExistingPartyId(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="">Create new record</option>
                      {parties
                        .filter((p) => p.companyId === activeLead.companyId)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            Link: {p.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-1.5 text-slate-600">
                    <input
                      type="checkbox"
                      checked={createOnboardingTask}
                      onChange={(e) => setCreateOnboardingTask(e.target.checked)}
                    />
                    <span>Create onboarding follow-up task</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleConvertLead()}
                    className="w-full rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800"
                  >
                    Convert Lead
                  </button>
                </>
              )}
            </div>

            <div className="space-y-3 rounded-lg bg-slate-50 p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                <XCircle className="h-3.5 w-3.5 text-rose-600" />
                <span>Mark Lead Lost</span>
              </p>
              <select
                value={lostReasonId}
                onChange={(e) => setLostReasonId(e.target.value)}
                disabled={activeLead.status === 'CONVERTED'}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Select lost reason...</option>
                {lostReasons.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Closure notes (optional)"
                value={lostNotes}
                onChange={(e) => setLostNotes(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
              <button
                type="button"
                disabled={activeLead.status === 'CONVERTED'}
                onClick={() => void handleMarkLost()}
                className="w-full rounded border border-rose-300 bg-rose-50 px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                Mark Lost
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <form onSubmit={handleLogActivity} className="space-y-2 rounded-lg border border-slate-200 p-4 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <PhoneCall className="h-3.5 w-3.5 text-teal-700" />
                  <span>Log Call, Meeting, or Email</span>
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={actType}
                    onChange={(e) =>
                      setActType(e.target.value as 'CALL' | 'MEETING' | 'EMAIL' | 'NOTE')
                    }
                    className="rounded border border-slate-300 px-2 py-1.5"
                  >
                    <option value="CALL">Phone Call</option>
                    <option value="MEETING">Meeting</option>
                    <option value="EMAIL">Email</option>
                    <option value="NOTE">General Update</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Subject *"
                    value={actSubject}
                    onChange={(e) => setActSubject(e.target.value)}
                    className="rounded border border-slate-300 px-2 py-1.5"
                    required
                  />
                </div>
                {actType === 'CALL' && (
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={callDir}
                      onChange={(e) => setCallDir(e.target.value as 'OUTBOUND' | 'INBOUND')}
                      className="rounded border border-slate-300 px-2 py-1.5"
                    >
                      <option value="OUTBOUND">Outbound</option>
                      <option value="INBOUND">Inbound</option>
                    </select>
                    <select
                      value={callOutcome}
                      onChange={(e) =>
                        setCallOutcome(
                          e.target.value as
                            | 'CONNECTED'
                            | 'NO_ANSWER'
                            | 'VOICEMAIL'
                            | 'CALLBACK_REQUESTED',
                        )
                      }
                      className="rounded border border-slate-300 px-2 py-1.5"
                    >
                      <option value="CONNECTED">Connected</option>
                      <option value="NO_ANSWER">No Answer</option>
                      <option value="VOICEMAIL">Voicemail</option>
                      <option value="CALLBACK_REQUESTED">Callback Requested</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      placeholder="Minutes"
                      value={callDuration}
                      onChange={(e) => setCallDuration(e.target.value)}
                      className="rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                )}
                {actType === 'MEETING' && (
                  <input
                    type="text"
                    placeholder="Meeting location or branch"
                    value={meetingLocation}
                    onChange={(e) => setMeetingLocation(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                )}
                <textarea
                  rows={2}
                  placeholder="Summary notes..."
                  value={actBody}
                  onChange={(e) => setActBody(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
                <button
                  type="submit"
                  className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white"
                >
                  Log Activity
                </button>
              </form>

              <form onSubmit={handleScheduleFollowUp} className="space-y-2 rounded-lg border border-slate-200 p-4 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <CalendarClock className="h-3.5 w-3.5 text-amber-600" />
                  <span>Schedule Follow-Up</span>
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Follow-up action *"
                    value={followUpTitle}
                    onChange={(e) => setFollowUpTitle(e.target.value)}
                    className="rounded border border-slate-300 px-2 py-1.5"
                    required
                  />
                  <input
                    type="datetime-local"
                    value={followUpDue}
                    onChange={(e) => setFollowUpDue(e.target.value)}
                    className="rounded border border-slate-300 px-2 py-1.5"
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white"
                >
                  Schedule Follow-Up
                </button>
              </form>

              <form onSubmit={handleAddNote} className="space-y-2 rounded-lg border border-slate-200 p-4 text-xs">
                <p className="font-semibold text-slate-900">Notes &amp; Attachments</p>
                <textarea
                  rows={2}
                  placeholder="Write an internal note..."
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-slate-600">
                    <input
                      type="checkbox"
                      checked={notePinned}
                      onChange={(e) => setNotePinned(e.target.checked)}
                    />
                    <span>Pin note</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">
                      <Paperclip className="h-3 w-3" />
                      <span>Attach File</span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => void handleUploadAttachment(e.target.files?.[0] ?? null)}
                      />
                    </label>
                    <button
                      type="submit"
                      className="rounded bg-slate-900 px-3 py-1 font-medium text-white"
                    >
                      Save Note
                    </button>
                  </div>
                </div>
              </form>
            </div>

            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-900">
                  Activity History ({activeLead.activities?.length ?? 0})
                </p>
                <div className="mt-2 max-h-60 space-y-2 overflow-y-auto text-xs">
                  {(activeLead.activities ?? []).map((act) => (
                    <div key={act.id} className="rounded bg-slate-50 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-900">{act.subject}</span>
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {act.activityType}
                        </span>
                      </div>
                      {act.body && <p className="mt-1 text-slate-600">{act.body}</p>}
                      <p className="mt-1 text-[10px] text-slate-400">
                        {act.createdBy?.displayName} · {new Date(act.occurredAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {(activeLead.tasks?.length ?? 0) > 0 && (
                <div className="rounded-lg border border-slate-200 p-4 text-xs">
                  <p className="font-semibold text-slate-900">Scheduled Tasks</p>
                  <div className="mt-2 space-y-1.5">
                    {(activeLead.tasks ?? []).map((t) => (
                      <div key={t.id} className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5">
                        <div>
                          <p className="font-medium text-slate-900">{t.title}</p>
                          <p className="text-[10px] text-slate-500">
                            Due {new Date(t.dueAt).toLocaleString()} · {t.status}
                          </p>
                        </div>
                        {t.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() =>
                              void apiRequest(
                                accessToken,
                                `/tenants/${tenantId}/crm/tasks/${t.id}/complete`,
                                { method: 'POST' },
                              ).then(() => {
                                void openLeadDetail(activeLead.id);
                                void onRefresh();
                              })
                            }
                            className="inline-flex items-center gap-1 rounded bg-teal-700 px-2 py-1 text-[10px] font-medium text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Complete
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(activeLead.attachments?.length ?? 0) > 0 && (
                <div className="rounded-lg border border-slate-200 p-4 text-xs">
                  <p className="font-semibold text-slate-900">Attachments</p>
                  <div className="mt-2 space-y-1.5">
                    {(activeLead.attachments ?? []).map((att) => (
                      <div key={att.id} className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5">
                        <span className="font-mono text-[11px]">{att.fileName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void downloadAttachmentBlob(accessToken, tenantId, att.id, att.fileName)
                          }
                          className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                        >
                          <Download className="h-3 w-3" /> Download
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
