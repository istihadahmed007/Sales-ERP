'use client';

import { useState, type FormEvent } from 'react';
import {
  PAYMENT_TERMS,
  type Customer,
  type CustomerType,
  type PaymentTerms,
} from '@salesflow/shared-types';
import { Modal } from '@/components/ui/Modal';
import { useErp, type CustomerInput } from '../store/useErp';

interface CustomerFormModalProps {
  open: boolean;
  onClose: () => void;
  editingCustomer?: Customer | null;
}

export function CustomerFormModal({
  open,
  onClose,
  editingCustomer,
}: CustomerFormModalProps) {
  if (!open) return null;
  return (
    <CustomerFormContent
      key={editingCustomer?.id ?? 'new-customer'}
      onClose={onClose}
      editingCustomer={editingCustomer}
    />
  );
}

function CustomerFormContent({
  onClose,
  editingCustomer,
}: {
  onClose: () => void;
  editingCustomer?: Customer | null;
}) {
  const { db, addCustomer, updateCustomer } = useErp();

  const [type, setType] = useState<CustomerType>(
    editingCustomer?.type ?? 'company',
  );
  const [name, setName] = useState(editingCustomer?.name ?? '');
  const [companyName, setCompanyName] = useState(
    editingCustomer?.companyName ?? '',
  );
  const [email, setEmail] = useState(editingCustomer?.email ?? '');
  const [phone, setPhone] = useState(editingCustomer?.phone ?? '');
  const [billingAddress, setBillingAddress] = useState(
    editingCustomer?.billingAddress ?? '',
  );
  const [shippingAddress, setShippingAddress] = useState(
    editingCustomer?.shippingAddress ?? '',
  );
  const [paymentTerms, setPaymentTerms] = useState<PaymentTerms>(
    editingCustomer?.paymentTerms ?? db.settings.defaultPaymentTerms ?? 'Net 30',
  );
  const [taxExempt, setTaxExempt] = useState(
    editingCustomer?.taxExempt ?? false,
  );
  const [assignedRep, setAssignedRep] = useState(
    editingCustomer?.assignedRep ??
      (db.settings.currentUser || db.settings.reps[0] || ''),
  );
  const [status, setStatus] = useState<'Active' | 'Inactive'>(
    editingCustomer?.status ?? 'Active',
  );
  const [contactId, setContactId] = useState(editingCustomer?.contactId ?? '');
  const [notes, setNotes] = useState(editingCustomer?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const repOptions = Array.from(
    new Set(
      [...db.settings.reps, db.settings.currentUser, assignedRep].filter(
        Boolean,
      ),
    ),
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Primary contact name is required.';
    if (type === 'company' && !companyName.trim()) {
      nextErrors.companyName = 'Company name is required for business accounts.';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: CustomerInput = {
      type,
      name: name.trim(),
      companyName: companyName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      billingAddress: billingAddress.trim(),
      shippingAddress: shippingAddress.trim(),
      paymentTerms,
      taxExempt,
      assignedRep,
      status,
      notes: notes.trim(),
      contactId: contactId || null,
    };

    setSaving(true);
    try {
      if (editingCustomer) {
        await updateCustomer(editingCustomer.id, payload);
      } else {
        await addCustomer(payload);
      }
      onClose();
    } catch (err) {
      setErrors({
        submit:
          err instanceof Error ? err.message : 'Unable to save customer.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={
        editingCustomer
          ? `Edit Customer — ${editingCustomer.companyName || editingCustomer.name}`
          : 'New Customer Account'
      }
      subtitle="Manage billing details, payment terms, tax exemption, and assigned representative."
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
            form="customer-form"
            disabled={saving}
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700 disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : editingCustomer
                ? 'Save Account'
                : 'Create Customer'}
          </button>
        </>
      }
    >
      <form
        id="customer-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        {errors.submit && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errors.submit}
          </p>
        )}

        {!editingCustomer && db.contacts.length > 0 && (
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
                  if (c.companyName) setCompanyName(c.companyName);
                  if (c.email) setEmail(c.email);
                  if (c.phone) setPhone(c.phone);
                  if (c.address) {
                    setBillingAddress(c.address);
                    setShippingAddress(c.address);
                  }
                }
              }}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm"
            >
              <option value="">Create / auto-link from details below</option>
              {db.contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                  {c.companyName ? ` (${c.companyName})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Account Type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as CustomerType)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm"
            >
              <option value="company">Business / Company</option>
              <option value="individual">Individual Buyer</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Account Status
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as 'Active' | 'Inactive')
              }
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm"
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-company"
            >
              Company Name {type === 'company' ? '*' : '(Optional)'}
            </label>
            <input
              id="cust-company"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Business name"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
            {errors.companyName && (
              <p className="mt-1 text-xs text-rose-600">{errors.companyName}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-name"
            >
              Primary Contact Name *
            </label>
            <input
              id="cust-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contact full name"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-rose-600">{errors.name}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-email"
            >
              Email
            </label>
            <input
              id="cust-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="billing@company.com"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
            {errors.email && (
              <p className="mt-1 text-xs text-rose-600">{errors.email}</p>
            )}
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-phone"
            >
              Phone
            </label>
            <input
              id="cust-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1..."
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-terms"
            >
              Payment Terms
            </label>
            <select
              id="cust-terms"
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value as PaymentTerms)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm"
            >
              {PAYMENT_TERMS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-rep"
            >
              Assigned Rep
            </label>
            <select
              id="cust-rep"
              value={assignedRep}
              onChange={(e) => setAssignedRep(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm"
            >
              {repOptions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-billing"
            >
              Billing Address
            </label>
            <input
              id="cust-billing"
              type="text"
              value={billingAddress}
              onChange={(e) => setBillingAddress(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              className="mb-1 block text-xs font-medium text-slate-700"
              htmlFor="cust-shipping"
            >
              Shipping Address
            </label>
            <input
              id="cust-shipping"
              type="text"
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={taxExempt}
            onChange={(e) => setTaxExempt(e.target.checked)}
            className="rounded border-[#deddf0] text-lavender-700"
          />
          Tax-Exempt Account (defaults quotes &amp; orders to 0% tax)
        </label>

        <div>
          <label
            className="mb-1 block text-xs font-medium text-slate-700"
            htmlFor="cust-notes"
          >
            Account Notes
          </label>
          <textarea
            id="cust-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm"
          />
        </div>
      </form>
    </Modal>
  );
}
