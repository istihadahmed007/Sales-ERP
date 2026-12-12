'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  Edit3,
  FileSpreadsheet,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Save,
  User,
} from 'lucide-react';
import {
  Badge,
  DeliveryStatusBadge,
  EmailStatusBadge,
  InvoiceStatusBadge,
  LeadStageBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  QuoteStatusBadge,
} from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { formatDate, formatDateTime, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import {
  getCustomerDaysSinceLastOrder,
  isCustomerReorderDue,
} from '../automation/automationEngine';
import { deriveInvoiceStatus } from '../invoices/invoiceService';
import { useErp } from '../store/useErp';
import { CustomerFormModal } from './CustomerFormModal';

type ProfileTab =
  | 'orders'
  | 'quotes'
  | 'invoices'
  | 'emails'
  | 'leads'
  | 'activity';

export function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const router = useRouter();
  const { db, currency, timezone, updateCustomer, openEmailComposer } = useErp();

  const customer = useMemo(
    () => db.customers.find((c) => c.id === id) ?? null,
    [db.customers, id],
  );

  const [activeTab, setActiveTab] = useState<ProfileTab>('orders');
  const [editOpen, setEditOpen] = useState(false);
  const [notesState, setNotesState] = useState<{
    customerKey: string;
    value: string;
  } | null>(null);

  if (!customer) {
    return (
      <EmptyState
        icon={<Building2 className="h-5 w-5" />}
        title="Customer not found"
        description="This customer account may have been removed or the link is invalid."
        action={
          <Link
            href="/customers"
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
          >
            Back to Customers
          </Link>
        }
      />
    );
  }

  const today = todayISO(new Date(), timezone);
  const displayName = customer.companyName || customer.name;
  const relatedLeads = db.leads.filter((l) => l.customerId === customer.id);
  const relatedQuotes = db.quotes
    .filter((q) => q.customerId === customer.id)
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  const relatedOrders = db.orders
    .filter((o) => o.customerId === customer.id)
    .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  const relatedInvoices = db.invoices
    .filter((i) => i.customerId === customer.id)
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  const relatedEmails = db.recentEmails.filter(
    (e) =>
      e.customerId === customer.id ||
      (customer.contactId && e.contactId === customer.contactId) ||
      (customer.email && e.toEmail.toLowerCase() === customer.email.toLowerCase()),
  );
  const relatedActivities = db.activities
    .filter((a) => a.customerId === customer.id)
    .slice(0, 20);

  const lifetimeRevenue = relatedOrders
    .filter((o) => o.status !== 'Cancelled')
    .reduce((s, o) => s + o.total, 0);
  const openBalance = relatedInvoices
    .filter((i) => i.status !== 'Draft')
    .reduce((s, i) => s + i.balanceDue, 0);

  const { daysSinceLastOrder, lastOrderDate } = getCustomerDaysSinceLastOrder(
    customer,
    db.orders,
    today,
  );
  const reorderDue = isCustomerReorderDue(
    customer,
    db.orders,
    db.settings.automation.customerReorderReminderDays,
    today,
  );

  const notesDraft =
    notesState?.customerKey === customer.id
      ? notesState.value
      : customer.notes;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <Link
          href="/customers"
          className="inline-flex items-center gap-1 hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Customers
        </Link>
        <span>/</span>
        <span className="font-mono">{customer.accountCode}</span>
      </div>

      <PageHeader
        title={displayName}
        description={`${customer.type === 'company' ? 'Business Account' : 'Individual'} • ${customer.paymentTerms} • Rep: ${customer.assignedRep}`}
        actions={
          <>
            {customer.email && (
              <button
                type="button"
                onClick={() =>
                  openEmailComposer({
                    toEmail: customer.email,
                    recipientLabel: displayName,
                    customerId: customer.id,
                    contactId: customer.contactId,
                    templateKey: 'welcome',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-lavender-700"
              >
                <Mail className="h-4 w-4" />
                Send Email
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Edit3 className="h-4 w-4" />
              Edit Account
            </button>
            <button
              type="button"
              onClick={() =>
                router.push(`/quotes?new=1&customerId=${customer.id}`)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <FileSpreadsheet className="h-4 w-4" />
              New Quote
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Lifetime Sales</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {formatCurrency(lifetimeRevenue, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Open Balance</p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              openBalance > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(openBalance, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Sales Orders</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {relatedOrders.filter((o) => o.status !== 'Cancelled').length}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Last Order</p>
          <div className="mt-1 flex items-center gap-2">
            <p className="text-xl font-semibold text-navy-900 tabular-nums">
              {lastOrderDate ? formatDate(lastOrderDate) : 'None'}
            </p>
            {reorderDue && (
              <Badge tone="amber">
                <RefreshCw className="h-3 w-3" /> {daysSinceLastOrder}d
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-4 rounded-2xl border border-[#e8e7f5] bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy-900">
              Account Details
            </h2>
            <div className="flex items-center gap-1.5">
              {customer.taxExempt && <Badge tone="lavender">Tax Exempt</Badge>}
              <Badge tone={customer.status === 'Active' ? 'emerald' : 'slate'}>
                {customer.status}
              </Badge>
            </div>
          </div>

          <div className="space-y-2.5 text-xs text-slate-700">
            <p className="flex items-center gap-2">
              <User className="h-3.5 w-3.5 text-slate-400" />
              {customer.name}
            </p>
            <p className="flex items-center gap-2">
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              {customer.email || '—'}
            </p>
            <p className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 text-slate-400" />
              {customer.phone || '—'}
            </p>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <div>
                <p className="font-medium text-slate-500">Billing</p>
                <p>{customer.billingAddress || '—'}</p>
                <p className="mt-1.5 font-medium text-slate-500">Shipping</p>
                <p>{customer.shippingAddress || '—'}</p>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <label
              htmlFor="profile-notes"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Internal Account Notes
            </label>
            <textarea
              id="profile-notes"
              rows={3}
              value={notesDraft}
              onChange={(e) =>
                setNotesState({ customerKey: customer.id, value: e.target.value })
              }
              className="w-full rounded-lg border border-[#deddf0] px-2.5 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() =>
                void updateCustomer(customer.id, { notes: notesDraft })
              }
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <Save className="h-3.5 w-3.5" />
              Save Notes
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white lg:col-span-2">
          <div className="flex flex-wrap border-b border-[#e8e7f5] bg-[#fafafe] px-3 pt-2">
            {(
              [
                ['orders', `Orders (${relatedOrders.length})`],
                ['quotes', `Quotes (${relatedQuotes.length})`],
                ['invoices', `Invoices (${relatedInvoices.length})`],
                ['emails', `Emails (${relatedEmails.length})`],
                ['leads', `Leads (${relatedLeads.length})`],
                ['activity', `Activity (${relatedActivities.length})`],
              ] as Array<[ProfileTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  activeTab === key
                    ? 'border-lavender-600 text-lavender-700'
                    : 'border-transparent text-slate-500 hover:text-navy-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-4">
            {activeTab === 'orders' &&
              (relatedOrders.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No sales orders recorded for this customer.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {relatedOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                    >
                      <div>
                        <Link
                          href={`/orders?orderId=${ord.id}`}
                          className="font-mono font-semibold text-lavender-700 hover:underline"
                        >
                          {ord.orderNumber}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {formatDate(ord.orderDate)} • {ord.lineItems.length}{' '}
                          items
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <OrderStatusBadge status={ord.status} />
                        <PaymentStatusBadge status={ord.paymentStatus} />
                        <DeliveryStatusBadge status={ord.deliveryStatus} />
                        <span className="ml-2 font-semibold text-navy-900 tabular-nums">
                          {formatCurrency(ord.total, currency)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}

            {activeTab === 'quotes' &&
              (relatedQuotes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No quotes issued for this account yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {relatedQuotes.map((q) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <Link
                          href={`/quotes?quoteId=${q.id}`}
                          className="font-mono font-semibold text-lavender-700 hover:underline"
                        >
                          {q.quoteNumber}
                        </Link>
                        <p className="text-xs text-slate-500">
                          Issued {formatDate(q.issueDate)} • Expires{' '}
                          {formatDate(q.expiryDate)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <QuoteStatusBadge status={q.status} />
                        <span className="font-semibold text-navy-900 tabular-nums">
                          {formatCurrency(q.total, currency)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}

            {activeTab === 'invoices' &&
              (relatedInvoices.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No invoices generated for this customer yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {relatedInvoices.map((inv) => {
                    const status = deriveInvoiceStatus(inv, today);
                    return (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-3 py-3 text-sm"
                      >
                        <div>
                          <Link
                            href={`/invoices?invoiceId=${inv.id}`}
                            className="font-mono font-semibold text-lavender-700 hover:underline"
                          >
                            {inv.invoiceNumber}
                          </Link>
                          <p className="text-xs text-slate-500">
                            Order {inv.orderNumber} • Due{' '}
                            {formatDate(inv.dueDate)}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <InvoiceStatusBadge status={status} />
                          <div className="text-right tabular-nums">
                            <p className="font-semibold text-navy-900">
                              {formatCurrency(inv.total, currency)}
                            </p>
                            {inv.balanceDue > 0 && (
                              <p className="text-xs text-amber-700">
                                Bal: {formatCurrency(inv.balanceDue, currency)}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

            {activeTab === 'emails' &&
              (relatedEmails.length === 0 ? (
                <div className="py-6 text-center text-sm text-slate-500">
                  <p>No emails sent to this customer yet.</p>
                  {customer.email && (
                    <button
                      type="button"
                      onClick={() =>
                        openEmailComposer({
                          toEmail: customer.email,
                          recipientLabel: displayName,
                          customerId: customer.id,
                          contactId: customer.contactId,
                          templateKey: 'welcome',
                        })
                      }
                      className="mt-2 rounded-lg bg-lavender-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-lavender-700"
                    >
                      Send First Email
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {relatedEmails.map((em) => (
                    <div key={em.id} className="py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-navy-900">
                          {em.subject}
                        </span>
                        <EmailStatusBadge status={em.status} />
                      </div>
                      <p className="mt-1 text-slate-500">
                        {em.provider} • To: {em.toEmail} •{' '}
                        {formatDateTime(em.sentAt ?? em.createdAt, timezone)}
                      </p>
                    </div>
                  ))}
                </div>
              ))}

            {activeTab === 'leads' &&
              (relatedLeads.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No linked leads.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {relatedLeads.map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between py-3 text-sm"
                    >
                      <div>
                        <Link
                          href={`/leads?leadId=${l.id}`}
                          className="font-medium text-navy-900 hover:text-lavender-700"
                        >
                          {l.company} — {l.name}
                        </Link>
                        <p className="text-xs text-slate-500">{l.source}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <LeadStageBadge stage={l.status} />
                        <span className="font-semibold tabular-nums">
                          {formatCurrency(l.estimatedValue, currency)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}

            {activeTab === 'activity' &&
              (relatedActivities.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No activity logged for this account yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {relatedActivities.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl border border-slate-100 bg-[#fafafe] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-navy-900">
                          {act.title}
                        </span>
                        <span className="text-slate-400">
                          {formatDateTime(act.createdAt, timezone)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-600">{act.description}</p>
                    </div>
                  ))}
                </div>
              ))}
          </div>
        </div>
      </div>

      <CustomerFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        editingCustomer={customer}
      />
    </div>
  );
}
