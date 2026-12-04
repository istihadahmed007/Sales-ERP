'use client';

import { useState } from 'react';
import { CheckCircle2, Mail, MessageSquare, ShieldAlert, Webhook, XCircle } from 'lucide-react';
import { apiRequest } from '@/lib/crm-client';
import { NotificationTemplateRecord, WebhookEndpointRecord } from '@/lib/workflows-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  templates: NotificationTemplateRecord[];
  webhooks: WebhookEndpointRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function WorkflowTemplatesTab({
  accessToken,
  tenantId,
  companyId,
  templates,
  webhooks,
  onRefresh,
  onNotify,
}: Props) {
  const [busy, setBusy] = useState(false);

  // Template form
  const [tplKey, setTplKey] = useState('');
  const [tplName, setTplName] = useState('');
  const [channel, setChannel] = useState<'EMAIL' | 'WHATSAPP' | 'IN_APP' | 'WEBHOOK'>('WHATSAPP');
  const [subjectTemplate, setSubjectTemplate] = useState('');
  const [bodyTemplate, setBodyTemplate] = useState('');
  const [submitWa, setSubmitWa] = useState(true);

  // WhatsApp Approval input map per templateId
  const [metaIdMap, setMetaIdMap] = useState<Record<string, string>>({});

  // Webhook form
  const [whKey, setWhKey] = useState('');
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whMethod, setWhMethod] = useState('POST');
  const [whSecret, setWhSecret] = useState('');

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/workflows/templates`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: companyId || undefined,
          key: tplKey,
          name: tplName,
          channel,
          subjectTemplate: subjectTemplate || undefined,
          bodyTemplate,
          submitForWhatsAppApproval: channel === 'WHATSAPP' ? submitWa : false,
        }),
      });
      setTplKey('');
      setTplName('');
      setSubjectTemplate('');
      setBodyTemplate('');
      onNotify(
        channel === 'WHATSAPP'
          ? 'WhatsApp template created cleanly in PENDING_APPROVAL/DRAFT status.'
          : 'Notification template created.',
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create template', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveWhatsApp(templateId: string) {
    const extId = (metaIdMap[templateId] ?? '').trim() || `meta_wa_${templateId.slice(0, 8)}`;
    setBusy(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/workflows/templates/${templateId}/whatsapp/approve`,
        {
          method: 'POST',
          body: JSON.stringify({ whatsappTemplateId: extId, whatsappLanguage: 'en_US' }),
        },
      );
      onNotify(`WhatsApp template approved (${extId}).`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Approval denied or failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectWhatsApp(templateId: string) {
    setBusy(true);
    try {
      await apiRequest(
        accessToken,
        `/tenants/${tenantId}/workflows/templates/${templateId}/whatsapp/reject`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Rejected by governance admin' }),
        },
      );
      onNotify('WhatsApp template marked REJECTED.');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rejection failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(accessToken, `/tenants/${tenantId}/workflows/webhooks`, {
        method: 'POST',
        body: JSON.stringify({
          companyId: companyId || undefined,
          key: whKey,
          name: whName,
          url: whUrl,
          httpMethod: whMethod,
          signingSecret: whSecret || undefined,
        }),
      });
      setWhKey('');
      setWhName('');
      setWhUrl('');
      setWhSecret('');
      onNotify('Signed webhook endpoint registered.');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to register webhook', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Notification & Approved WhatsApp Templates */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Mail className="h-4 w-4 text-teal-700" />
            <span>Notification &amp; Approved WhatsApp Templates ({templates.length})</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Supports safe `{'{{payload.*}}'}` interpolation. WhatsApp templates must be APPROVED with a verified template ID before execution.
          </p>
        </div>

        <form onSubmit={handleCreateTemplate} className="space-y-2.5 text-xs">
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              required
              placeholder="Key (e.g. BOOKING_WA)"
              value={tplKey}
              onChange={(e) => setTplKey(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
            />
            <input
              required
              placeholder="Template Name"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <select
              value={channel}
              onChange={(e) =>
                setChannel(e.target.value as 'EMAIL' | 'WHATSAPP' | 'IN_APP' | 'WEBHOOK')
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="WHATSAPP">WhatsApp Template</option>
              <option value="EMAIL">Email Template</option>
              <option value="IN_APP">In-App Notification</option>
              <option value="WEBHOOK">Webhook Payload</option>
            </select>
          </div>
          {(channel === 'EMAIL' || channel === 'IN_APP') && (
            <input
              placeholder="Subject / Title (e.g. Welcome {{payload.fullName}})"
              value={subjectTemplate}
              onChange={(e) => setSubjectTemplate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          )}
          <textarea
            required
            rows={3}
            placeholder="Body template (e.g. Hi {{payload.guestName}}, booking {{payload.bookingNumber}} is confirmed.)"
            value={bodyTemplate}
            onChange={(e) => setBodyTemplate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
          <div className="flex items-center justify-between gap-2">
            {channel === 'WHATSAPP' ? (
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={submitWa}
                  onChange={(e) => setSubmitWa(e.target.checked)}
                />
                <span>Submit for WhatsApp Governance Approval</span>
              </label>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Save Template
            </button>
          </div>
        </form>

        <div className="max-h-96 space-y-2.5 overflow-y-auto border-t border-slate-100 pt-3">
          {templates.length === 0 ? (
            <p className="text-xs text-slate-500">No templates configured yet.</p>
          ) : (
            templates.map((t) => (
              <div key={t.id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-white">
                      {t.channel}
                    </span>
                    <span className="font-mono font-semibold text-slate-900">{t.key}</span>
                    <span className="text-slate-600">{t.name}</span>
                  </div>
                  {t.channel === 'WHATSAPP' && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        t.whatsappApprovalStatus === 'APPROVED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : t.whatsappApprovalStatus === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {t.whatsappApprovalStatus === 'APPROVED' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <ShieldAlert className="h-3 w-3" />
                      )}
                      <span>{t.whatsappApprovalStatus}</span>
                    </span>
                  )}
                </div>
                <p className="rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
                  {t.bodyTemplate}
                </p>
                {t.whatsappTemplateId && (
                  <p className="font-mono text-[11px] text-emerald-700">
                    External Template ID: {t.whatsappTemplateId} ({t.whatsappLanguage ?? 'en_US'})
                  </p>
                )}
                {t.channel === 'WHATSAPP' && t.whatsappApprovalStatus !== 'APPROVED' && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <input
                      placeholder="Meta/BSP Template ID (e.g. meta_order_v1)"
                      value={metaIdMap[t.id] ?? ''}
                      onChange={(e) =>
                        setMetaIdMap((prev) => ({ ...prev, [t.id]: e.target.value }))
                      }
                      className="flex-1 rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleApproveWhatsApp(t.id)}
                      className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                    >
                      <MessageSquare className="h-3 w-3" />
                      <span>Approve WhatsApp</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRejectWhatsApp(t.id)}
                      className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-[11px] text-rose-700"
                    >
                      <XCircle className="h-3 w-3" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Signed Webhooks Registry */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Webhook className="h-4 w-4 text-indigo-700" />
            <span>HMAC-Signed Outgoing Webhooks ({webhooks.length})</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Every delivery carries `X-SalesFlow-Signature: sha256=...` and SSRF URL protection.
          </p>
        </div>

        <form onSubmit={handleCreateWebhook} className="space-y-2.5 text-xs">
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              required
              placeholder="Key (e.g. OMS_HOOK)"
              value={whKey}
              onChange={(e) => setWhKey(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
            />
            <input
              required
              placeholder="Endpoint Name"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <select
              value={whMethod}
              onChange={(e) => setWhMethod(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
            </select>
          </div>
          <input
            required
            type="url"
            placeholder="https://hooks.partner.example/salesflow"
            value={whUrl}
            onChange={(e) => setWhUrl(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
          />
          <div className="flex items-center gap-2">
            <input
              placeholder="Signing secret (auto-generated if blank)"
              value={whSecret}
              onChange={(e) => setWhSecret(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Register Webhook
            </button>
          </div>
        </form>

        <div className="max-h-96 space-y-2 overflow-y-auto border-t border-slate-100 pt-3 text-xs">
          {webhooks.length === 0 ? (
            <p className="text-slate-500">No external webhooks registered.</p>
          ) : (
            webhooks.map((wh) => (
              <div key={wh.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-900">
                    {wh.key} · {wh.name}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px]">
                    {wh.httpMethod} · {wh.timeoutMs}ms
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-indigo-700">{wh.url}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Signing secret: <span className="font-mono">{wh.signingSecretMasked}</span>
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
