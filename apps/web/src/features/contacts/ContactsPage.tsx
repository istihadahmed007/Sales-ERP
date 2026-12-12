'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Building2,
  Contact2,
  Download,
  Edit3,
  History,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { Contact } from '@salesflow/shared-types';
import { Badge, EmailStatusBadge } from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { apiDownloadBlob, apiRequest } from '@/lib/api-client';
import { formatDateTime } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { useErp } from '../store/useErp';

const PAGE_SIZE = 12;

interface ContactCommunicationHistory {
  contact: Contact;
  linkedCustomers: Array<{ id: string; accountCode: string; name: string }>;
  linkedLeads: Array<{ id: string; company: string; status: string }>;
  linkedQuotes: Array<{
    id: string;
    quoteNumber: string;
    status: string;
    total: number;
  }>;
  linkedOrders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    total: number;
  }>;
  linkedInvoices: Array<{
    id: string;
    invoiceNumber: string;
    status: string;
    balanceDue: number;
  }>;
  emails: Array<{
    id: string;
    provider: string;
    status:
      | 'DRAFT'
      | 'SCHEDULED'
      | 'QUEUED'
      | 'SENDING'
      | 'SENT'
      | 'FAILED'
      | 'CANCELLED';
    toEmail: string;
    subject: string;
    sentAt: string | null;
    createdAt: string;
  }>;
  activities: Array<{
    id: string;
    title: string;
    description: string;
    actor: string;
    createdAt: string;
  }>;
}

export function ContactsPage() {
  const {
    db,
    authMode,
    accessToken,
    activeCompanyId,
    currency,
    timezone,
    createContact,
    updateContact,
    deleteContact,
    importContactsCsv,
    convertContact,
    openEmailComposer,
    pushToast,
    refreshWorkspace,
  } = useErp();

  const searchParams = useSearchParams();
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);

  const [historyContactId, setHistoryContactId] = useState<string | null>(() =>
    searchParams.get('contactId'),
  );
  const [historyData, setHistoryData] =
    useState<ContactCommunicationHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const openForm = (contact?: Contact) => {
    setEditing(contact ?? null);
    setFullName(contact?.fullName ?? '');
    setCompanyName(contact?.companyName ?? '');
    setJobTitle(contact?.jobTitle ?? '');
    setEmail(contact?.email ?? '');
    setPhone(contact?.phone ?? '');
    setAddress(contact?.address ?? '');
    setNotes(contact?.notes ?? '');
    setMarketingOptIn(
      contact ? contact.marketingOptIn && !contact.unsubscribedAt : true,
    );
    setFormError(null);
    setFormOpen(true);
  };

  const canCallApi = Boolean(
    activeCompanyId && (authMode === 'disabled' || accessToken),
  );

  const openHistory = useCallback(
    async (contactId: string) => {
      if (!canCallApi || !activeCompanyId) return;
      setHistoryContactId(contactId);
      setHistoryLoading(true);
      try {
        const data = await apiRequest<ContactCommunicationHistory>(
          `/contacts/${contactId}/history`,
          { accessToken, companyId: activeCompanyId },
        );
        setHistoryData(data);
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Could not load contact history',
          description: err instanceof Error ? err.message : 'Request failed',
        });
      } finally {
        setHistoryLoading(false);
      }
    },
    [accessToken, activeCompanyId, canCallApi, pushToast],
  );

  const paramContactId = searchParams.get('contactId');
  const lastOpenedParamRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      paramContactId &&
      canCallApi &&
      activeCompanyId &&
      lastOpenedParamRef.current !== paramContactId
    ) {
      lastOpenedParamRef.current = paramContactId;
      void openHistory(paramContactId);
    }
  }, [paramContactId, canCallApi, activeCompanyId, openHistory]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim()) {
      setFormError('Full name is required.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateContact(editing.id, {
          fullName,
          companyName,
          jobTitle,
          email,
          phone,
          address,
          notes,
          marketingOptIn,
          unsubscribed: !marketingOptIn,
        });
      } else {
        await createContact({
          fullName,
          companyName,
          jobTitle,
          email,
          phone,
          address,
          notes,
          marketingOptIn,
        });
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save contact.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSyncGoogle = async () => {
    if (!canCallApi || !activeCompanyId) return;
    setSyncingGoogle(true);
    try {
      const res = await apiRequest<{
        importedCount: number;
        updatedCount: number;
        skippedCount: number;
        conflictCount: number;
      }>('/integrations/google-contacts/sync', {
        method: 'POST',
        accessToken,
        companyId: activeCompanyId,
        body: { overwriteManual: false },
      });
      await refreshWorkspace();
      pushToast({
        type: 'success',
        title: 'Google Contacts synchronized',
        description: `${res.importedCount} imported, ${res.updatedCount} updated, ${res.conflictCount} manual CRM edits protected.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Google Contacts sync unavailable',
        description:
          err instanceof Error
            ? err.message
            : 'Connect Google Contacts in Settings -> Integrations.',
      });
    } finally {
      setSyncingGoogle(false);
    }
  };

  const handleCsvFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.contacts.filter((c) => {
      if (sourceFilter !== 'ALL' && c.source !== sourceFilter) return false;
      if (q) {
        return (
          c.fullName.toLowerCase().includes(q) ||
          (c.companyName ?? '').toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [db.contacts, query, sourceFilter]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
  );
  const paginated = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Contacts Directory"
        description="Unified business contacts synchronized with Google Contacts, CSV import/export, and deduplicated by normalized email and phone."
        actions={
          <>
            <button
              type="button"
              disabled={syncingGoogle}
              onClick={() => void handleSyncGoogle()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingGoogle ? 'animate-spin' : ''}`}
              />
              {syncingGoogle ? 'Syncing Google...' : 'Sync Google Contacts'}
            </button>

            <button
              type="button"
              onClick={() => setCsvOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Upload className="h-3.5 w-3.5" />
              Import CSV
            </button>

            <button
              type="button"
              onClick={() => {
                if (!canCallApi || !activeCompanyId) return;
                void apiDownloadBlob('/contacts/export-csv', {
                  accessToken,
                  companyId: activeCompanyId,
                  filename: 'contacts.csv',
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={() => openForm()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
            >
              <Plus className="h-4 w-4" />
              Add Contact
            </button>
          </>
        }
      />

      {/* Filter bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#e8e7f5] bg-white p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, company, email, phone..."
            className="w-full rounded-lg border border-[#deddf0] py-1.5 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="ALL">All Sources</option>
          <option value="MANUAL">Manual</option>
          <option value="GOOGLE_CONTACTS">Google Contacts</option>
          <option value="CSV_IMPORT">CSV Import</option>
          <option value="CRM_MIGRATION">CRM Migration</option>
        </select>
        <span className="text-xs text-slate-500 tabular-nums">
          {filtered.length} contact{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Contact2 className="h-5 w-5" />}
          title={
            db.contacts.length === 0
              ? 'No contacts yet'
              : 'No contacts match your search'
          }
          description={
            db.contacts.length === 0
              ? 'Add contacts manually, import a CSV file, or connect Google Contacts in Settings -> Integrations to sync real contacts.'
              : 'Clear your search query or source filter to view contacts.'
          }
          action={
            <>
              <button
                type="button"
                onClick={() => openForm()}
                className="rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
              >
                + Add Contact
              </button>
              <Link
                href="/settings?tab=integrations"
                className="rounded-lg border border-[#deddf0] px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
              >
                Configure Google Contacts
              </Link>
            </>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Email &amp; Phone</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">CRM Links</th>
                  <th className="px-4 py-3">Email Consent</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginated.map((c) => (
                  <tr key={c.id} className="hover:bg-[#fafafe]">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900">{c.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {c.companyName || 'Individual'}
                        {c.jobTitle ? ` • ${c.jobTitle}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <p>{c.email || '—'}</p>
                      <p className="text-slate-500">{c.phone || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          c.source === 'GOOGLE_CONTACTS'
                            ? 'indigo'
                            : c.source === 'CSV_IMPORT'
                              ? 'amber'
                              : 'slate'
                        }
                      >
                        {c.source === 'GOOGLE_CONTACTS'
                          ? 'Google Contacts'
                          : c.source === 'CSV_IMPORT'
                            ? 'CSV'
                            : 'Manual'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex flex-wrap gap-1.5">
                        {c.linkedCustomerId ? (
                          <Link
                            href={`/customers/${c.linkedCustomerId}`}
                            className="font-medium text-lavender-700 hover:underline"
                          >
                            Customer Profile
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void convertContact(c.id, 'customer')}
                            className="text-slate-600 hover:text-lavender-700 hover:underline"
                          >
                            + Customer
                          </button>
                        )}
                        <span className="text-slate-300">•</span>
                        <button
                          type="button"
                          onClick={() => void convertContact(c.id, 'lead')}
                          className="inline-flex items-center gap-0.5 text-slate-600 hover:text-lavender-700 hover:underline"
                        >
                          <UserPlus className="h-3 w-3" />
                          Lead ({c.linkedLeadCount ?? 0})
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {c.unsubscribedAt || !c.marketingOptIn ? (
                        <Badge tone="rose">Unsubscribed</Badge>
                      ) : (
                        <Badge tone="emerald">Opted In</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {c.email && (
                          <button
                            type="button"
                            onClick={() =>
                              openEmailComposer({
                                toEmail: c.email!,
                                recipientLabel: c.fullName,
                                contactId: c.id,
                                customerId: c.linkedCustomerId,
                                templateKey: 'welcome',
                              })
                            }
                            title="Email contact"
                            className="rounded-lg border border-[#e8e7f5] p-1.5 text-lavender-700 hover:bg-lavender-50"
                          >
                            <Mail className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void openHistory(c.id)}
                          title="Communication & CRM History"
                          className="rounded-lg border border-[#e8e7f5] p-1.5 text-slate-700 hover:bg-[#fafafe]"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openForm(c)}
                          title="Edit contact"
                          className="rounded-lg border border-[#e8e7f5] p-1.5 text-slate-700 hover:bg-[#fafafe]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              typeof window !== 'undefined' &&
                              !window.confirm(
                                `Delete contact "${c.fullName}"? Linked customers and leads will remain.`,
                              )
                            ) {
                              return;
                            }
                            void deleteContact(c.id).catch((err) => {
                              pushToast({
                                type: 'error',
                                title: 'Could not delete contact',
                                description:
                                  err instanceof Error ? err.message : undefined,
                              });
                            });
                          }}
                          title="Delete contact"
                          className="rounded-lg border border-[#e8e7f5] p-1.5 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={filtered.length}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Create/Edit Contact Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Contact — ${editing.fullName}` : 'New Contact'}
        subtitle="Manual edits are protected from automatic Google Contacts sync overwrites."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="contact-form"
              disabled={saving}
              className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Contact'}
            </button>
          </>
        }
      >
        <form
          id="contact-form"
          onSubmit={(e) => void handleSave(e)}
          className="space-y-4"
        >
          {formError && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Company Name
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Job Title
              </label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="rounded border-[#deddf0]"
            />
            Subscribed / marketing email consent active
          </label>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="Import Contacts from CSV"
        subtitle="Deduplicates automatically against normalized email & phone numbers."
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCsvOpen(false)}
              className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!csvText.trim()) return;
                await importContactsCsv(csvText, overwriteManual);
                setCsvText('');
                setCsvOpen(false);
              }}
              className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
            >
              Import Contacts
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Choose CSV File (Full Name, Company, Email, Phone, Address)
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileUpload}
              className="block w-full text-xs text-slate-600"
            />
          </div>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Full Name,Company,Email,Phone&#10;Jane Doe,Acme Co,jane@acme.com,+15551234567"
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 font-mono text-xs"
          />
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={overwriteManual}
              onChange={(e) => setOverwriteManual(e.target.checked)}
              className="rounded border-[#deddf0]"
            />
            Allow CSV import to overwrite manually edited CRM fields
          </label>
        </div>
      </Modal>

      {/* Contact Communication & Linked Entities Drawer */}
      <Drawer
        open={Boolean(historyContactId)}
        onClose={() => {
          setHistoryContactId(null);
          setHistoryData(null);
        }}
        title={historyData?.contact.fullName ?? 'Contact History'}
        subtitle={
          historyData?.contact.email ||
          historyData?.contact.phone ||
          'Communication & CRM Timeline'
        }
      >
        {historyLoading ? (
          <p className="text-sm text-slate-500">Loading history...</p>
        ) : !historyData ? (
          <p className="text-sm text-slate-500">
            Select a contact to view linked quotes, orders, invoices, and emails.
          </p>
        ) : (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#e8e7f5] p-3">
                <p className="font-semibold text-navy-900">
                  Linked Customers ({historyData.linkedCustomers.length})
                </p>
                {historyData.linkedCustomers.map((lc) => (
                  <Link
                    key={lc.id}
                    href={`/customers/${lc.id}`}
                    className="mt-1 flex items-center gap-1 text-lavender-700 hover:underline"
                  >
                    <Building2 className="h-3 w-3" />
                    {lc.name} ({lc.accountCode})
                  </Link>
                ))}
              </div>
              <div className="rounded-xl border border-[#e8e7f5] p-3">
                <p className="font-semibold text-navy-900">
                  Quotes / Orders / Invoices
                </p>
                <p className="mt-1 text-slate-600">
                  {historyData.linkedQuotes.length} quotes •{' '}
                  {historyData.linkedOrders.length} orders •{' '}
                  {historyData.linkedInvoices.length} invoices
                </p>
                {historyData.linkedInvoices.map((inv) => (
                  <p key={inv.id} className="mt-1 text-slate-700">
                    {inv.invoiceNumber}: {formatCurrency(inv.balanceDue, currency)} due
                  </p>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">
                Email Communication History ({historyData.emails.length})
              </h3>
              {historyData.emails.length === 0 ? (
                <p className="text-slate-500">No emails recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {historyData.emails.map((em) => (
                    <div
                      key={em.id}
                      className="rounded-xl border border-[#e8e7f5] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-navy-900">
                          {em.subject}
                        </span>
                        <EmailStatusBadge status={em.status} />
                      </div>
                      <p className="mt-1 text-slate-500">
                        {em.provider} • {em.toEmail} •{' '}
                        {formatDateTime(em.sentAt ?? em.createdAt, timezone)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
