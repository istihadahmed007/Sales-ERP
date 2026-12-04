'use client';

import { useState } from 'react';
import { GitBranch, Plus, ShieldCheck } from 'lucide-react';
import {
  apiRequest,
  AuditLogRecord,
  CompanyRecord,
  CrmLeadSource,
  CrmLostReason,
  CrmPipeline,
  CrmSegment,
} from '@/lib/crm-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companies: CompanyRecord[];
  selectedCompanyId: string;
  pipelines: CrmPipeline[];
  sources: CrmLeadSource[];
  lostReasons: CrmLostReason[];
  segments: CrmSegment[];
  auditLogs: AuditLogRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function CrmConfigTab({
  accessToken,
  tenantId,
  companies,
  selectedCompanyId,
  pipelines,
  sources,
  lostReasons,
  segments,
  auditLogs,
  onRefresh,
  onNotify,
}: Props) {
  // Custom Pipeline form
  const [pipeKey, setPipeKey] = useState('');
  const [pipeName, setPipeName] = useState('');
  const [pipeVertical, setPipeVertical] = useState('TRAVEL');
  const [stagesCsv, setStagesCsv] = useState(
    'INQUIRY:Travel Inquiry:OPEN:10\nITINERARY:Itinerary Built:QUALIFIED:45\nPROPOSAL:Quote Sent:QUALIFIED:75\nWON:Booked / Won:WON:100\nLOST:Lost:LOST:0',
  );

  // Source / Lost Reason / Segment forms
  const [srcKey, setSrcKey] = useState('');
  const [srcName, setSrcName] = useState('');
  const [srcChannel, setSrcChannel] = useState('DIRECT');

  const [reasonKey, setReasonKey] = useState('');
  const [reasonName, setReasonName] = useState('');

  const [segCompanyId, setSegCompanyId] = useState(selectedCompanyId || companies[0]?.id || '');
  const [segKey, setSegKey] = useState('');
  const [segName, setSegName] = useState('');
  const [segColor, setSegColor] = useState('#0f766e');

  async function handleCreatePipeline(e: React.FormEvent) {
    e.preventDefault();
    const validStageTypes = ['OPEN', 'QUALIFIED', 'WON', 'LOST'] as const;
    const stages = stagesCsv
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line, index) => {
        const [k, n, st, prob] = line.split(':');
        const normalizedStageType = (st || 'OPEN').trim().toUpperCase();
        const stageType = validStageTypes.includes(
          normalizedStageType as (typeof validStageTypes)[number],
        )
          ? (normalizedStageType as 'OPEN' | 'QUALIFIED' | 'WON' | 'LOST')
          : 'OPEN';
        return {
          key: (k || `STAGE_${index + 1}`).trim().toUpperCase(),
          name: (n || `Stage ${index + 1}`).trim(),
          stageType,
          sortOrder: index + 1,
          probability: Number(prob ?? 25),
        };
      });

    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/pipelines`, {
        method: 'POST',
        body: JSON.stringify({
          key: pipeKey,
          name: pipeName,
          vertical: pipeVertical,
          stages,
        }),
      });
      setPipeKey('');
      setPipeName('');
      onNotify('Custom sales pipeline created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create pipeline', 'err');
    }
  }

  async function handleCreateSource(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/sources`, {
        method: 'POST',
        body: JSON.stringify({ key: srcKey, name: srcName, channel: srcChannel }),
      });
      setSrcKey('');
      setSrcName('');
      onNotify('Lead source created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create lead source', 'err');
    }
  }

  async function handleCreateLostReason(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/lost-reasons`, {
        method: 'POST',
        body: JSON.stringify({ key: reasonKey, name: reasonName }),
      });
      setReasonKey('');
      setReasonName('');
      onNotify('Lost reason created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create lost reason', 'err');
    }
  }

  async function handleCreateSegment(e: React.FormEvent) {
    e.preventDefault();
    const cid = segCompanyId || selectedCompanyId || companies[0]?.id;
    if (!cid) {
      onNotify('Select a company first.', 'err');
      return;
    }
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/crm/segments`, {
        method: 'POST',
        body: JSON.stringify({ companyId: cid, key: segKey, name: segName, color: segColor }),
      });
      setSegKey('');
      setSegName('');
      onNotify('Customer segment created');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create segment', 'err');
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <GitBranch className="h-4 w-4 text-teal-700" />
            <span>Sales Pipelines ({pipelines.length})</span>
          </h4>
          <form onSubmit={handleCreatePipeline} className="space-y-2 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="KEY (e.g. TRAVEL_B2B)"
                value={pipeKey}
                onChange={(e) => setPipeKey(e.target.value.toUpperCase())}
                className="rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                required
              />
              <input
                type="text"
                placeholder="Pipeline Name"
                value={pipeName}
                onChange={(e) => setPipeName(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1.5"
                required
              />
              <select
                value={pipeVertical}
                onChange={(e) => setPipeVertical(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1.5"
              >
                <option value="GENERAL">General</option>
                <option value="RETAIL">Retail</option>
                <option value="TRAVEL">Travel</option>
              </select>
            </div>
            <textarea
              rows={4}
              value={stagesCsv}
              onChange={(e) => setStagesCsv(e.target.value)}
              className="w-full rounded border border-slate-300 p-2 font-mono text-[11px]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded bg-teal-700 px-3 py-1.5 font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add Custom Pipeline
            </button>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {pipelines.map((p) => (
              <div key={p.id} className="py-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{p.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {p.key} · {p.vertical}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {p.stages.map((st) => (
                    <span
                      key={st.id}
                      className="rounded px-2 py-0.5 text-[10px] font-medium text-white"
                      style={{ backgroundColor: st.color || '#334155' }}
                    >
                      {st.name} ({st.probability}%)
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <h4 className="text-sm font-semibold text-slate-900">Customer Segments ({segments.length})</h4>
            <form onSubmit={handleCreateSegment} className="grid grid-cols-4 gap-2">
              <select
                value={segCompanyId || selectedCompanyId || companies[0]?.id || ''}
                onChange={(e) => setSegCompanyId(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1.5"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="KEY (VIP_RETAIL)"
                value={segKey}
                onChange={(e) => setSegKey(e.target.value.toUpperCase())}
                className="rounded border border-slate-300 px-2 py-1.5 font-mono"
                required
              />
              <input
                type="text"
                placeholder="Segment Name"
                value={segName}
                onChange={(e) => setSegName(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1.5"
                required
              />
              <div className="flex gap-1">
                <input
                  type="color"
                  value={segColor}
                  onChange={(e) => setSegColor(e.target.value)}
                  className="h-8 w-8 rounded border border-slate-300"
                />
                <button
                  type="submit"
                  className="flex-1 rounded bg-slate-900 px-2 py-1.5 font-medium text-white"
                >
                  Add
                </button>
              </div>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {segments.map((s) => (
                <span
                  key={s.id}
                  className="rounded-full px-2.5 py-1 text-[11px] font-medium text-white"
                  style={{ backgroundColor: s.color || '#0f766e' }}
                >
                  {s.name} ({s._count?.parties ?? 0})
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <h4 className="font-semibold text-slate-900">Lead Sources ({sources.length})</h4>
              <form onSubmit={handleCreateSource} className="space-y-2">
                <input
                  type="text"
                  placeholder="KEY (e.g. TRADE_SHOW)"
                  value={srcKey}
                  onChange={(e) => setSrcKey(e.target.value.toUpperCase())}
                  className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                  required
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Source Name"
                    value={srcName}
                    onChange={(e) => setSrcName(e.target.value)}
                    className="flex-1 rounded border border-slate-300 px-2 py-1.5"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Channel"
                    value={srcChannel}
                    onChange={(e) => setSrcChannel(e.target.value)}
                    className="w-20 rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <button type="submit" className="w-full rounded bg-slate-900 py-1.5 text-white">
                  Add Lead Source
                </button>
              </form>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {sources.map((src) => (
                  <div key={src.id} className="flex justify-between text-[11px]">
                    <span>{src.name}</span>
                    <span className="font-mono text-slate-500">{src.channel}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <h4 className="font-semibold text-slate-900">Lost Lead Reasons ({lostReasons.length})</h4>
              <form onSubmit={handleCreateLostReason} className="space-y-2">
                <input
                  type="text"
                  placeholder="KEY (e.g. VISA_REJECTED)"
                  value={reasonKey}
                  onChange={(e) => setReasonKey(e.target.value.toUpperCase())}
                  className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                  required
                />
                <input
                  type="text"
                  placeholder="Reason Name"
                  value={reasonName}
                  onChange={(e) => setReasonName(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                  required
                />
                <button type="submit" className="w-full rounded bg-slate-900 py-1.5 text-white">
                  Add Lost Reason
                </button>
              </form>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {lostReasons.map((r) => (
                  <div key={r.id} className="text-[11px] text-slate-700">
                    {r.name}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-teal-700" />
          <span>CRM &amp; Security Audit History ({auditLogs.length})</span>
        </h4>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">Timestamp</th>
                <th className="px-3 py-2 font-medium">Action</th>
                <th className="px-3 py-2 font-medium">Actor</th>
                <th className="px-3 py-2 font-medium">Resource</th>
                <th className="px-3 py-2 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 font-mono font-medium text-slate-900">{log.action}</td>
                  <td className="px-3 py-2 text-slate-600">{log.actor?.email ?? 'System'}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                    {log.resourceType} {log.resourceId ? `(${log.resourceId.slice(0, 8)})` : ''}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        log.outcome === 'SUCCESS'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {log.outcome}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
