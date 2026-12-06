import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/ui/Modal';
import {
  PAYMENT_TERMS,
  type Customer,
  type CustomerType,
  type PaymentTerms,
} from '../../types/erp';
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
    editingCustomer?.paymentTerms ?? 'Net 30',
  );
  const [taxExempt, setTaxExempt] = useState(
    editingCustomer?.taxExempt ?? false,
  );
  const [assignedRep, setAssignedRep] = useState(
    editingCustomer?.assignedRep ??
      (db.settings.currentUser !== 'Sales Manager'
        ? db.settings.currentUser
        : (db.settings.reps[0] ?? 'Maya Lin')),
  );
  const [status, setStatus] = useState<'Active' | 'Inactive'>(
    editingCustomer?.status ?? 'Active',
  );
  const [notes, setNotes] = useState(editingCustomer?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) {
      nextErrors.name =
        type === 'company'
          ? 'Primary contact name is required.'
          : 'Customer full name is required.';
    }
    if (type === 'company' && !companyName.trim()) {
      nextErrors.companyName = 'Company name is required for business accounts.';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!email.trim() && !phone.trim()) {
      nextErrors.email = 'Provide at least an email or phone number.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: CustomerInput = {
      type,
      name,
      companyName,
      email,
      phone,
      billingAddress,
      shippingAddress: shippingAddress.trim() || billingAddress,
      paymentTerms,
      taxExempt,
      assignedRep,
      status,
      notes,
    };

    if (editingCustomer) {
      updateCustomer(editingCustomer.id, payload);
    } else {
      addCustomer(payload);
    }
    onClose();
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
      subtitle="Supports wholesale companies and individual buyers."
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
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
          >
            {editingCustomer ? 'Save Customer' : 'Create Customer'}
          </button>
        </>
      }
    >
      <form id="customer-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex gap-3">
          {(['company', 'individual'] as CustomerType[]).map((kind) => (
            <label
              key={kind}
              className={`flex flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium transition ${
                type === kind
                  ? 'border-lavender-500 bg-lavender-50 text-lavender-800'
                  : 'border-[#e8e7f5] bg-white text-slate-700 hover:bg-[#fafafe]'
              }`}
            >
              <input
                type="radio"
                name="customer-type"
                value={kind}
                checked={type === kind}
                onChange={() => setType(kind)}
                className="sr-only"
              />
              {kind === 'company' ? 'Company / Business' : 'Individual Contact'}
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-company">
              Company Name {type === 'company' ? '*' : '(Optional)'}
            </label>
            <input
              id="cust-company"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Harbor Bistro Hospitality"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.companyName && (
              <p className="mt-1 text-xs text-rose-600">{errors.companyName}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-name">
              {type === 'company' ? 'Primary Contact Name *' : 'Full Name *'}
            </label>
            <input
              id="cust-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rachel Chen"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-rose-600">{errors.name}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-email">
              Email
            </label>
            <input
              id="cust-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ap@customer.com"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
            {errors.email && (
              <p className="mt-1 text-xs text-rose-600">{errors.email}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-phone">
              Phone
            </label>
            <input
              id="cust-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(312) 555-0166"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-terms">
              Payment Terms
            </label>
            <select
              id="cust-terms"
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value as PaymentTerms)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {PAYMENT_TERMS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-rep">
              Assigned Sales Rep
            </label>
            <select
              id="cust-rep"
              value={assignedRep}
              onChange={(e) => setAssignedRep(e.target.value)}
              className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              {db.settings.reps.map((rep) => (
                <option key={rep} value={rep}>
                  {rep}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-billing">
              Billing Address
            </label>
            <input
              id="cust-billing"
              type="text"
              value={billingAddress}
              onChange={(e) => setBillingAddress(e.target.value)}
              placeholder="Street, City, State ZIP"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-shipping">
              Shipping / Dock Address
            </label>
            <input
              id="cust-shipping"
              type="text"
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              placeholder="Defaults to billing address if blank"
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <div className="flex items-center gap-6 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={taxExempt}
                onChange={(e) => setTaxExempt(e.target.checked)}
                className="h-4 w-4 rounded border-[#deddf0] text-lavender-700"
              />
              Tax Exempt (Resale Certificate)
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-status">
              Account Status
            </label>
            <select
              id="cust-status"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as 'Active' | 'Inactive')
              }
              className="w-full rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="cust-notes">
              Account Notes
            </label>
            <textarea
              id="cust-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receiving dock hours, pallet specs, buyer preferences..."
              className="w-full rounded-lg border border-[#deddf0] px-3 py-2 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
