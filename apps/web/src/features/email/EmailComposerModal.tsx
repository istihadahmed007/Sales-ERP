'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CalendarClock, FileText, Mail, Send } from 'lucide-react';
import type { EmailAttachmentType } from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { useErp } from '../store/useErp';

export function EmailComposerModal() {
  const { db, emailComposerPrefill, closeEmailComposer, sendEmail } = useErp();

  const [toEmail, setToEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [provider, setProvider] = useState<'AUTO' | 'GMAIL' | 'SMTP'>('AUTO');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [attachmentType, setAttachmentType] =
    useState<EmailAttachmentType>('NONE');
  const [scheduledFor, setScheduledFor] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!emailComposerPrefill) return;
    setToEmail(emailComposerPrefill.toEmail ?? '');
    setCcEmail('');
    setProvider('AUTO');
    setAttachmentType(emailComposerPrefill.attachmentType ?? 'NONE');
    setScheduledFor('');
    setError(null);

    const matchedTpl = emailComposerPrefill.templateKey
      ? db.emailTemplates.find(
          (t) => t.key === emailComposerPrefill.templateKey && t.active,
        )
      : undefined;

    if (matchedTpl) {
      setTemplateId(matchedTpl.id);
      setSubject(emailComposerPrefill.subject || matchedTpl.subject);
      setBodyText(emailComposerPrefill.bodyText || matchedTpl.bodyText);
    } else {
      setTemplateId('');
      setSubject(emailComposerPrefill.subject ?? '');
      setBodyText(emailComposerPrefill.bodyText ?? '');
    }
  }, [db.emailTemplates, emailComposerPrefill]);

  if (!emailComposerPrefill) return null;

  const handleTemplateSelect = (id: string) => {
    setTemplateId(id);
    const tpl = db.emailTemplates.find((t) => t.id === id);
    if (tpl) {
      setSubject(tpl.subject);
      setBodyText(tpl.bodyText);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!toEmail.trim() || !subject.trim() || !bodyText.trim()) {
      setError('Recipient email, subject, and message body are required.');
      return;
    }

    setSending(true);
    try {
      await sendEmail({
        toEmail: toEmail.trim(),
        ccEmail: ccEmail.trim() || undefined,
        subject: subject.trim(),
        bodyText,
        provider: provider === 'AUTO' ? undefined : provider,
        templateId: templateId || undefined,
        contactId: emailComposerPrefill.contactId,
        customerId: emailComposerPrefill.customerId,
        leadId: emailComposerPrefill.leadId,
        quoteId: emailComposerPrefill.quoteId,
        orderId: emailComposerPrefill.orderId,
        invoiceId: emailComposerPrefill.invoiceId,
        attachmentType,
        attachmentId:
          attachmentType === 'QUOTE_PDF'
            ? emailComposerPrefill.attachmentId ?? emailComposerPrefill.quoteId
            : attachmentType === 'INVOICE_PDF'
              ? emailComposerPrefill.attachmentId ??
                emailComposerPrefill.invoiceId
              : undefined,
        scheduledFor: scheduledFor
          ? new Date(scheduledFor).toISOString()
          : undefined,
      });
      closeEmailComposer();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to send email. Verify Gmail or SMTP in Settings -> Integrations.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open
      onClose={closeEmailComposer}
      title="Compose Email"
      subtitle={
        emailComposerPrefill.recipientLabel
          ? `To ${emailComposerPrefill.recipientLabel}`
          : 'Send via connected Gmail OAuth or workspace SMTP'
      }
      size="lg"
      footer={
        <>
          <Link
            href="/settings?tab=integrations"
            onClick={closeEmailComposer}
            className="mr-auto text-xs font-medium text-lavender-700 hover:underline"
          >
            Configure Gmail / SMTP
          </Link>
          <button
            type="button"
            onClick={closeEmailComposer}
            className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="email-composer-form"
            disabled={sending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-50"
          >
            {scheduledFor ? (
              <CalendarClock className="h-4 w-4" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {sending
              ? 'Sending...'
              : scheduledFor
                ? 'Schedule Email'
                : 'Send Email'}
          </button>
        </>
      }
    >
      <form
        id="email-composer-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Recipient Email *
            </label>
            <input
              type="email"
              required
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="client@company.com"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              CC (Optional)
            </label>
            <input
              type="email"
              value={ccEmail}
              onChange={(e) => setCcEmail(e.target.value)}
              placeholder="copy@company.com"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Email Template
            </label>
            <select
              value={templateId}
              onChange={(e) => handleTemplateSelect(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="">Custom message</option>
              {db.emailTemplates
                .filter((t) => t.active)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Sending Provider
            </label>
            <select
              value={provider}
              onChange={(e) =>
                setProvider(e.target.value as 'AUTO' | 'GMAIL' | 'SMTP')
              }
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="AUTO">Auto (Connected Gmail or SMTP)</option>
              <option value="GMAIL">Gmail OAuth</option>
              <option value="SMTP">Workspace SMTP</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Subject *
          </label>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject line (supports {{companyName}}, {{quoteNumber}}, {{invoiceNumber}})"
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Message Body *
          </label>
          <textarea
            rows={7}
            required
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            placeholder="Write your message..."
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Variables supported:{' '}
            <code>{'{{recipientName}}'}</code>, <code>{'{{companyName}}'}</code>,{' '}
            <code>{'{{quoteNumber}}'}</code>, <code>{'{{invoiceNumber}}'}</code>,{' '}
            <code>{'{{balanceDue}}'}</code>
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#e8e7f5] bg-[#fafafe] p-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <FileText className="h-3.5 w-3.5 text-lavender-600" />
              PDF Attachment
            </label>
            <select
              value={attachmentType}
              onChange={(e) =>
                setAttachmentType(e.target.value as EmailAttachmentType)
              }
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="NONE">No PDF attachment</option>
              {(emailComposerPrefill.quoteId ||
                emailComposerPrefill.attachmentType === 'QUOTE_PDF') && (
                <option value="QUOTE_PDF">Attach Quotation PDF</option>
              )}
              {(emailComposerPrefill.invoiceId ||
                emailComposerPrefill.attachmentType === 'INVOICE_PDF') && (
                <option value="INVOICE_PDF">Attach Invoice PDF</option>
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Mail className="h-3.5 w-3.5 text-lavender-600" />
              Schedule Send (Optional)
            </label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-xs focus:border-lavender-500 focus:outline-hidden"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
