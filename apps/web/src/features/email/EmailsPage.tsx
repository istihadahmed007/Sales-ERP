'use client';

import { useMemo, useState } from 'react';
import type { EmailTemplate, EmailTemplateCategory } from '@salesflow/shared-types';
import {
  FileText,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { EmailStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { useErp } from '@/features/store/useErp';
import { formatDateTime } from '@/utils/date';

const TEMPLATE_CATEGORIES: EmailTemplateCategory[] = [
  'WELCOME',
  'FOLLOW_UP',
  'QUOTE',
  'ORDER',
  'PAYMENT',
  'INVOICE_OVERDUE',
  'REORDER',
  'CUSTOM',
];

export function EmailsPage() {
  const {
    db,
    timezone,
    openEmailComposer,
    retryEmail,
    saveEmailTemplate,
    pushToast,
  } = useErp();

  const [tab, setTab] = useState<'history' | 'templates'>('history');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(
    null,
  );
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] =
    useState<EmailTemplateCategory>('CUSTOM');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  const openTemplateEditor = (tpl?: EmailTemplate) => {
    if (tpl) {
      setEditingTemplate(tpl);
      setTplName(tpl.name);
      setTplCategory(tpl.category);
      setTplSubject(tpl.subject);
      setTplBody(tpl.bodyText);
    } else {
      setEditingTemplate(null);
      setTplName('');
      setTplCategory('CUSTOM');
      setTplSubject('');
      setTplBody('');
    }
    setTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplSubject.trim() || !tplBody.trim()) {
      pushToast({
        type: 'error',
        title: 'Template fields required',
        description: 'Enter a name, subject, and body text.',
      });
      return;
    }
    setSavingTpl(true);
    try {
      await saveEmailTemplate({
        id: editingTemplate?.id,
        key: editingTemplate?.key,
        name: tplName.trim(),
        category: tplCategory,
        subject: tplSubject.trim(),
        bodyText: tplBody,
        active: true,
      });
      setTemplateModalOpen(false);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not save template',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingTpl(false);
    }
  };

  const sortedMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...db.recentEmails]
      .filter((msg) => {
        if (statusFilter !== 'ALL' && msg.status !== statusFilter) return false;
        if (!q) return true;
        return (
          msg.toEmail.toLowerCase().includes(q) ||
          msg.fromEmail.toLowerCase().includes(q) ||
          msg.subject.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [db.recentEmails, searchQuery, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(sortedMessages.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedMessages = sortedMessages.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <div>
      <PageHeader
        title="Email Center & Templates"
        description="Send real emails through your connected Gmail or SMTP account with automatic delivery tracking and PDF attachments."
        actions={
          <>
            {tab === 'templates' && (
              <button
                type="button"
                onClick={() => openTemplateEditor()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#dfdef0] bg-white px-3.5 py-2 text-sm font-medium text-navy-900 hover:bg-lavender-50"
              >
                <Plus className="h-4 w-4" />
                New Template
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                openEmailComposer({
                  toEmail: '',
                  subject: '',
                  bodyText: '',
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
            >
              <Send className="h-4 w-4" />
              Compose Email
            </button>
          </>
        }
      />

      {/* Tabs */}
      <div className="mb-4 flex gap-2 border-b border-[#ececf7]">
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            tab === 'history'
              ? 'border-lavender-600 text-lavender-700'
              : 'border-transparent text-[#64657e] hover:text-navy-900'
          }`}
        >
          Delivery History ({sortedMessages.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('templates')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            tab === 'templates'
              ? 'border-lavender-600 text-lavender-700'
              : 'border-transparent text-[#64657e] hover:text-navy-900'
          }`}
        >
          Email Templates ({db.emailTemplates.length})
        </button>
      </div>

      {tab === 'history' ? (
        db.recentEmails.length === 0 ? (
          <EmptyState
            icon={<Mail className="h-6 w-6" />}
            title="No emails sent yet"
            description="Connect Gmail or SMTP in Settings -> Integrations, then compose emails directly from customer profiles, leads, quotes, orders, or invoices."
            action={
              <button
                type="button"
                onClick={() =>
                  openEmailComposer({ toEmail: '', subject: '', bodyText: '' })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
              >
                <Send className="h-4 w-4" />
                Compose Email
              </button>
            }
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col gap-3 rounded-2xl border border-[#e6e5f5] bg-white p-3.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8a8ba6]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search recipient, sender, or subject..."
                  className="w-full rounded-xl border border-[#dfdef0] py-1.5 pr-3 pl-9 text-sm text-navy-900 focus:border-lavender-500 focus:outline-hidden"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter email status"
                className="rounded-xl border border-[#dfdef0] bg-white px-3 py-1.5 text-sm text-navy-900"
              >
                <option value="ALL">All Statuses</option>
                <option value="SENT">Sent</option>
                <option value="SCHEDULED">Scheduled</option>
                <option value="QUEUED">Queued</option>
                <option value="FAILED">Failed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            {sortedMessages.length === 0 ? (
              <EmptyState
                icon={<Mail className="h-6 w-6" />}
                title="No matching emails"
                description="Adjust your search term or status filter."
              />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-sm">
                    <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                      <tr>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Recipient</th>
                        <th className="px-4 py-3">Subject</th>
                        <th className="px-4 py-3">Provider</th>
                        <th className="px-4 py-3">Timestamp</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ececf7]">
                      {pagedMessages.map((msg) => (
                        <tr key={msg.id} className="bg-white">
                          <td className="px-4 py-3">
                            <EmailStatusBadge status={msg.status} />
                            {msg.lastError && (
                              <p
                                className="mt-1 max-w-[200px] truncate text-[11px] text-rose-600"
                                title={msg.lastError}
                              >
                                {msg.lastError}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-navy-900">
                              {msg.toEmail}
                            </p>
                            <p className="text-xs text-[#8a8ba6]">
                              From: {msg.fromEmail}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-navy-900">
                              {msg.subject}
                            </p>
                            {msg.attachmentType !== 'NONE' && (
                              <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-lavender-700">
                                <Paperclip className="h-3 w-3" />
                                {msg.attachmentFilename || msg.attachmentType}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-[#52536b]">
                            {msg.provider}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#64657e]">
                            {msg.sentAt
                              ? `Sent ${formatDateTime(msg.sentAt, timezone)}`
                              : msg.scheduledFor
                                ? `Scheduled ${formatDateTime(msg.scheduledFor, timezone)}`
                                : formatDateTime(msg.createdAt, timezone)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {msg.status === 'FAILED' && (
                              <button
                                type="button"
                                disabled={retryingId === msg.id}
                                onClick={async () => {
                                  setRetryingId(msg.id);
                                  try {
                                    await retryEmail(msg.id);
                                  } catch (err) {
                                    pushToast({
                                      type: 'error',
                                      title: 'Email retry failed',
                                      description:
                                        err instanceof Error
                                          ? err.message
                                          : undefined,
                                    });
                                  } finally {
                                    setRetryingId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                              >
                                <RefreshCw className="h-3 w-3" />
                                Retry
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={safePage}
                  pageSize={PAGE_SIZE}
                  totalItems={sortedMessages.length}
                  onPageChange={setPage}
                />
              </div>
            )}
          </div>
        )
      ) : db.emailTemplates.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No email templates yet"
          description="Create reusable templates for quotes, invoices, payment receipts, and customer follow-ups."
          action={
            <button
              type="button"
              onClick={() => openTemplateEditor()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              New Template
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {db.emailTemplates.map((tpl) => (
            <div
              key={tpl.id}
              className="flex flex-col justify-between rounded-2xl border border-[#e6e5f5] bg-white p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-900">
                    <FileText className="h-4 w-4 text-lavender-600" />
                    {tpl.name}
                  </span>
                  <span className="rounded-full bg-[#f4f4fa] px-2.5 py-0.5 text-[11px] font-medium text-[#52536b]">
                    {tpl.category}
                  </span>
                </div>
                <p className="mt-2 text-xs font-medium text-[#52536b]">
                  Subject: {tpl.subject}
                </p>
                <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-xs text-[#64657e]">
                  {tpl.bodyText}
                </p>
              </div>
              <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#f0f0f8] pt-3">
                <button
                  type="button"
                  onClick={() =>
                    openEmailComposer({
                      toEmail: '',
                      templateKey: tpl.key,
                      subject: tpl.subject,
                      bodyText: tpl.bodyText,
                    })
                  }
                  className="rounded-lg border border-[#dfdef0] px-2.5 py-1 text-xs font-medium text-navy-900 hover:bg-lavender-50"
                >
                  Use Template
                </button>
                <button
                  type="button"
                  onClick={() => openTemplateEditor(tpl)}
                  className="rounded-lg bg-lavender-50 px-2.5 py-1 text-xs font-semibold text-lavender-700 hover:bg-lavender-100"
                >
                  Edit
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        title={
          editingTemplate
            ? `Edit Template: ${editingTemplate.name}`
            : 'Create Email Template'
        }
        subtitle="Use {{recipientName}}, {{companyName}}, {{documentNumber}}, {{total}} placeholders if desired."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTemplateModalOpen(false)}
              className="rounded-xl border border-[#dfdef0] bg-white px-4 py-2 text-sm font-medium text-[#4e4f68]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="email-template-form"
              disabled={savingTpl}
              className="rounded-xl bg-lavender-600 px-4 py-2 text-sm font-semibold text-white hover:bg-lavender-700 disabled:opacity-60"
            >
              {savingTpl ? 'Saving…' : 'Save Template'}
            </button>
          </>
        }
      >
        <form
          id="email-template-form"
          onSubmit={handleSaveTemplate}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Template Name *
              </label>
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52536b]">
                Category
              </label>
              <select
                value={tplCategory}
                onChange={(e) =>
                  setTplCategory(e.target.value as EmailTemplateCategory)
                }
                className="w-full rounded-xl border border-[#dfdef0] bg-white px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
              >
                {TEMPLATE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Subject Line *
            </label>
            <input
              type="text"
              value={tplSubject}
              onChange={(e) => setTplSubject(e.target.value)}
              className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52536b]">
              Plain-Text Body *
            </label>
            <textarea
              rows={8}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              className="w-full rounded-xl border border-[#dfdef0] px-3 py-2 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
