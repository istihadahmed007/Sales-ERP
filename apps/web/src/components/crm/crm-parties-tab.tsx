'use client';

import { useState } from 'react';
import { Building2, Download, Paperclip, Plus, Tag, Trash2, Upload } from 'lucide-react';
import {
  apiRequest,
  CompanyRecord,
  CrmActivity,
  CrmAttachmentMeta,
  CrmNote,
  CrmParty,
  CrmSegment,
  downloadAttachmentBlob,
} from '@/lib/crm-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companies: CompanyRecord[];
  selectedCompanyId: string;
  parties: CrmParty[];
  segments: CrmSegment[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function CrmPartiesTab({
  accessToken,
  tenantId,
  companies,
  selectedCompanyId,
  parties,
  segments,
  onRefresh,
  onNotify,
}: Props) {
  const [filterType, setFilterType] = useState<'ALL' | 'CUSTOMER' | 'SUPPLIER' | 'BOTH'>('ALL');
  const [filterSegmentId, setFilterSegmentId] = useState('');
  const [search, setSearch] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [companyId, setCompanyId] = useState(selectedCompanyId || companies[0]?.id || '');
  const [partyType, setPartyType] = useState<'CUSTOMER' | 'SUPPLIER' | 'BOTH'>('CUSTOMER');
  const [kind, setKind] = useState<'ORGANIZATION' | 'INDIVIDUAL'>('ORGANIZATION');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [industry, setIndustry] = useState('');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);

  const [selectedParty, setSelectedParty] = useState<CrmParty | null>(null);
  const [partyActivities, setPartyActivities] = useState<CrmActivity[]>([]);
  const [partyNotes, setPartyNotes] = useState<CrmNote[]>([]);
  const [noteContent, setNoteContent] = useState('');
  const [notePinned, setNotePinned] = useState(false);

  async function openPartyDetail(partyId: string) {
    try {
      const detail = await apiRequest<
        CrmParty & {
          activities?: CrmActivity[];
          notes?: CrmNote[];
          attachments?: CrmAttachmentMeta[];
        }
      >(accessToken, `/tenants/${tenantId}/crm/parties/${partyId}`);
      setSelectedParty(detail);
      setPartyActivities(detail.activities ?? []);
      setPartyNotes(detail.notes ?? []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load party details', 'err');
    }
  }

  async function handleCreateParty(e: React.FormEvent) {
    e.preventDefault();
    const targetCompanyId = companyId || selectedCompanyId || companies[0]?.id;
    if (!targetCompanyId) {
      onNotify('Create a company first before adding customers or suppliers.', 'err');
      return;
    }
    setSaving(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/parties`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: targetCompanyId,
          partyType,
          kind,
          name,
          email: email || undefined,
          phone: phone || undefined,
          industry: industry || undefined,
          city: city || undefined,
        }),
      });
      setName('');
      setEmail('');
      setPhone('');
      setIndustry('');
      setCity('');
      setShowCreate(false);
      onNotify('Customer/Supplier record created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create record', 'err');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleSegment(segmentId: string) {
    if (!selectedParty) return;
    const currentIds = (selectedParty.segments ?? []).map((s) => s.segmentId);
    const nextIds = currentIds.includes(segmentId)
      ? currentIds.filter((id) => id !== segmentId)
      : [...currentIds, segmentId];
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/parties/${selectedParty.id}/segments`, {
        method: 'PUT',
        body: JSON.stringify({ segmentIds: nextIds }),
      });
      onNotify('Updated customer segments');
      await openPartyDetail(selectedParty.id);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update segments', 'err');
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedParty || !noteContent.trim()) return;
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/notes`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: selectedParty.companyId,
          partyId: selectedParty.id,
          content: noteContent,
          isPinned: notePinned,
        }),
      });
      setNoteContent('');
      setNotePinned(false);
      await openPartyDetail(selectedParty.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add note', 'err');
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!selectedParty || !file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1]! : result;
      try {
        await apiRequest(accessToken, `/tenants/${tenantId}/crm/attachments`, {
          method: 'POST',
          body: JSON.stringify({
            companyId: selectedParty.companyId,
            partyId: selectedParty.id,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            contentBase64: base64,
          }),
        });
        onNotify(`Uploaded ${file.name}`);
        await openPartyDetail(selectedParty.id);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Attachment upload failed', 'err');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleDeleteParty(partyId: string) {
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/parties/${partyId}`, {
        method: 'DELETE',
      });
      if (selectedParty?.id === partyId) setSelectedParty(null);
      onNotify('Archived customer/supplier record');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to archive record', 'err');
    }
  }

  const filtered = parties.filter((p) => {
    if (filterType !== 'ALL' && p.partyType !== filterType) return false;
    if (filterSegmentId && !(p.segments ?? []).some((s) => s.segmentId === filterSegmentId)) {
      return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.email ?? '').toLowerCase().includes(q) ||
        (p.phone ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'CUSTOMER', 'SUPPLIER', 'BOTH'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                filterType === t
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t === 'ALL' ? 'All Records' : t}
            </button>
          ))}
          <select
            value={filterSegmentId}
            onChange={(e) => setFilterSegmentId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Segments</option>
            {segments.map((seg) => (
              <option key={seg.id} value={seg.id}>
                {seg.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Search name, code, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          />
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Customer / Supplier</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateParty}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3"
        >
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
          <select
            value={partyType}
            onChange={(e) => setPartyType(e.target.value as 'CUSTOMER' | 'SUPPLIER' | 'BOTH')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="CUSTOMER">Customer</option>
            <option value="SUPPLIER">Supplier</option>
            <option value="BOTH">Customer &amp; Supplier</option>
          </select>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as 'ORGANIZATION' | 'INDIVIDUAL')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="ORGANIZATION">Organization</option>
            <option value="INDIVIDUAL">Individual</option>
          </select>
          <input
            type="text"
            placeholder="Master Name *"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            required
          />
          <input
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Phone (+1-...)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Industry (e.g. Travel, Retail)"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="City"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Create Record'}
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

      <div className={`grid gap-6 ${selectedParty ? 'lg:grid-cols-3' : ''}`}>
        <div
          className={`${selectedParty ? 'lg:col-span-2' : ''} overflow-x-auto rounded-xl border border-slate-200 bg-white`}
        >
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Code / Name</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium">Segments</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No customer or supplier records match your current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((party) => (
                  <tr
                    key={party.id}
                    className={`hover:bg-slate-50 cursor-pointer ${
                      selectedParty?.id === party.id ? 'bg-teal-50/50' : ''
                    }`}
                    onClick={() => void openPartyDetail(party.id)}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{party.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {party.code} · {party.kind}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px]">
                        {party.partyType}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{party.email || '—'}</p>
                      <p>{party.phone || ''}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(party.segments ?? []).map((ps) => (
                          <span
                            key={ps.segmentId}
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
                            style={{ backgroundColor: ps.segment.color || '#0f766e' }}
                          >
                            {ps.segment.name}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {party.owner?.displayName ?? 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => void handleDeleteParty(party.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Archive record"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {selectedParty && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-mono text-teal-700">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>{selectedParty.code}</span>
                </div>
                <h4 className="mt-1 text-sm font-semibold text-slate-900">{selectedParty.name}</h4>
                <p className="text-xs text-slate-500">
                  {selectedParty.email || 'No email'} · {selectedParty.phone || 'No phone'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedParty(null)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>

            <div>
              <p className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                <Tag className="h-3.5 w-3.5 text-teal-700" />
                <span>Customer Segments</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {segments
                  .filter((s) => s.companyId === selectedParty.companyId)
                  .map((seg) => {
                    const active = (selectedParty.segments ?? []).some(
                      (ps) => ps.segmentId === seg.id,
                    );
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => void handleToggleSegment(seg.id)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium border ${
                          active
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {seg.name}
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold text-slate-800">Notes ({partyNotes.length})</p>
              <form onSubmit={handleAddNote} className="mt-2 space-y-2">
                <textarea
                  rows={2}
                  placeholder="Add customer note or account brief..."
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={notePinned}
                      onChange={(e) => setNotePinned(e.target.checked)}
                    />
                    <span>Pin note</span>
                  </label>
                  <button
                    type="submit"
                    className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                  >
                    Add Note
                  </button>
                </div>
              </form>
              <div className="mt-2 space-y-2 max-h-40 overflow-y-auto">
                {partyNotes.map((n) => (
                  <div key={n.id} className="rounded-lg bg-slate-50 p-2.5 text-xs">
                    <p className="text-slate-800">{n.content}</p>
                    <p className="mt-1 text-[10px] text-slate-500">
                      {n.isPinned ? 'Pinned · ' : ''}
                      {n.author?.displayName} · {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>Attachments ({selectedParty.attachments?.length ?? 0})</span>
                </p>
                <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3 w-3" />
                  <span>Upload</span>
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => void handleFileUpload(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
              <div className="mt-2 space-y-1.5">
                {(selectedParty.attachments ?? []).map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-mono text-[11px]">{att.fileName}</span>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadAttachmentBlob(accessToken, tenantId, att.id, att.fileName)
                      }
                      className="text-teal-700 hover:underline inline-flex items-center gap-1"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold text-slate-800">
                Recent Activities ({partyActivities.length})
              </p>
              <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto">
                {partyActivities.map((act) => (
                  <div key={act.id} className="rounded border border-slate-100 p-2 text-xs">
                    <span className="font-medium text-slate-900">{act.subject}</span>
                    <p className="text-[10px] text-slate-500">
                      {act.activityType} · {new Date(act.occurredAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
