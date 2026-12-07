'use client';

import { useState, type FormEvent } from 'react';
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  type Lead,
  type LeadSource,
  type LeadStage,
} from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { addDaysISO, todayISO } from '@/utils/date';
import { useErp, type LeadInput } from '../store/useErp';

interface LeadFormModalProps {
  open: boolean;
  onClose: () => void;
  editingLead?: Lead | null;
  defaultStage?: LeadStage;
}

export function LeadFormModal({
  open,
  onClose,
  editingLead,
  defaultStage = 'New',
}: LeadFormModalProps) {
  if (!open) return null;
  return (
    <LeadFormContent
      key={editingLead?.id ?? `new-${defaultStage}`}
      onClose={onClose}
      editingLead={editingLead}
      defaultStage={defaultStage}
    />
  );
}

function LeadFormContent({
  onClose,
  editingLead,
  defaultStage,
}: {
  onClose: () => void;
  editingLead?: Lead | null;
  defaultStage: LeadStage;
}) {
  const { db, currency, timezone, addLead, updateLead } = useErp();

  const [name, setName] = useState(editingLead?.name ?? '');
  const [company, setCompany] = useState(editingLead?.company ?? '');
  const [email, setEmail] = useState(editingLead?.email ?? '');
  const [phone, setPhone] = useState(editingLead?.phone ?? '');
  const [source, setSource] = useState<LeadSource>(
    editingLead?.source ?? 'Inbound Web',
  );
  const [owner, setOwner] = useState(
    editingLead?.owner ??
      (db.settings.currentUser || db.settings.reps[0] || ''),
  );
  const [estimatedValue, setEstimatedValue] = useState(
    editingLead ? String(editingLead.estimatedValue) : '0',
  );
  const [expectedCloseDate, setExpectedCloseDate] = useState(
    editingLead?.expectedCloseDate ||
      addDaysISO(todayISO(new Date(), timezone), 14),
  );
  const [status, setStatus] = useState<LeadStage>(
    editingLead?.status ?? defaultStage,
  );
  const [nextFollowUp, setNextFollowUp] = useState(
    editingLead?.nextFollowUp ?? addDaysISO(todayISO(new Date(), timezone), 1),
  );
  const [customerId, setCustomerId] = useState(editingLead?.customerId ?? '');
  const [contactId, setContactId] = useState(editingLead?.contactId ?? '');
  const [notes, setNotes] = useState(editingLead?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const repOptions = Array.from(
    new Set(
      [...db.settings.reps, db.settings.currentUser, owner].filter(Boolean),
    ),
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Contact name is required.';
    if (!company.trim()) nextErrors.company = 'Company or account name is required.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    const parsedVal = Number(estimatedValue);
    if (!Number.isFinite(parsedVal) || parsedVal < 0) {
      nextErrors.estimatedValue = `Estimated value must be 0 ${currency} or greater.`;
    }
    if (!expectedCloseDate) {
      nextErrors.expectedCloseDate = 'Expected close date is required.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: LeadInput = {
      name: name.trim(),
      company: company.trim(),
      email: email.trim(),
      phone: phone.trim(),
      source,
      owner,
      estimatedValue: parsedVal,
      expectedCloseDate,
      status,
      notes: notes.trim(),
      nextFollowUp,
      customerId: customerId || null,
      contactId: contactId || null,
    };

    setSaving(true);
    try {
      if (editingLead) {
        await updateLead(editingLead.id, payload);
      } else {
        await addLead(payload);
      }
      onClose();
    } catch (err) {
      setErrors({
        submit: err instanceof Error ? err.message : 'Unable to save lead.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editingLead ? `Edit Lead — ${editingLead.company}` : 'New Sales Lead'}
      subtitle="Capture prospect details, pipeline stage, and next follow-up."
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#deddf0] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="lead-form"
            disabled={saving}
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : editingLead
                ? 'Save Changes'
                : 'Create Lead'}
          </button>
        </>
      }
    >
      <form
        id="lead-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        {errors.submit && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errors.submit}
          </p>
        )}

        {!editingLead && db.contacts.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Link Existing Contact (Optional)
            </label>
            <select
              value={contactId}
              onChange={(e) => {
                const cid = e.target.value;
                setContactId(cid);
                const c = db.contacts.find((x) => x.id === cid);
                if (c) {
                  setName(c.fullName);
                  if (c.companyName) setCompany(c.companyName);
                  if (c.email) setEmail(c.email);
                  if (c.phone) setPhone(c.phone);
                }
              }}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="">Create / auto-link from details below</option>
              {db.contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                  {c.companyName ? ` (${c.companyName})` : ''}
                  {c.email ? ` — ${c.email}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-name"
            >
              Contact Name *
            </label>
            <input
              id="lead-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contact full name"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-rose-600">{errors.name}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-company"
            >
              Company / Account *
            </label>
            <input
              id="lead-company"
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Business name"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.company && (
              <p className="mt-1 text-xs text-rose-600">{errors.company}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-email"
            >
              Email
            </label>
            <input
              id="lead-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="buyer@company.com"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.email && (
              <p className="mt-1 text-xs text-rose-600">{errors.email}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-phone"
            >
              Phone
            </label>
            <input
              id="lead-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1..."
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-source"
            >
              Lead Source
            </label>
            <select
              id="lead-source"
              value={source}
              onChange={(e) => setSource(e.target.value as LeadSource)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-owner"
            >
              Assigned Owner
            </label>
            <select
              id="lead-owner"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {repOptions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-value"
            >
              Estimated Value ({currency}) *
            </label>
            <input
              id="lead-value"
              type="number"
              min="0"
              step="0.01"
              value={estimatedValue}
              onChange={(e) => setEstimatedValue(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm tabular-nums focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.estimatedValue && (
              <p className="mt-1 text-xs text-rose-600">
                {errors.estimatedValue}
              </p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-stage"
            >
              Pipeline Stage
            </label>
            <select
              id="lead-stage"
              value={status}
              onChange={(e) => setStatus(e.target.value as LeadStage)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {LEAD_STAGES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-close"
            >
              Expected Close Date *
            </label>
            <input
              id="lead-close"
              type="date"
              value={expectedCloseDate}
              onChange={(e) => setExpectedCloseDate(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.expectedCloseDate && (
              <p className="mt-1 text-xs text-rose-600">
                {errors.expectedCloseDate}
              </p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="lead-followup"
            >
              Next Follow-Up Date
            </label>
            <input
              id="lead-followup"
              type="date"
              value={nextFollowUp}
              onChange={(e) => setNextFollowUp(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>
        </div>

        <div>
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="lead-customer"
          >
            Linked Customer Account (Optional)
          </label>
          <select
            id="lead-customer"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="">Not linked yet (new prospect)</option>
            {db.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName || c.name} ({c.accountCode})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="lead-notes"
          >
            Notes
          </label>
          <textarea
            id="lead-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Qualification notes, product requirements..."
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>
      </form>
    </Modal>
  );
}
