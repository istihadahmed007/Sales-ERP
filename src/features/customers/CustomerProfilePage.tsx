import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
  InvoiceStatusBadge,
  LeadStageBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  QuoteStatusBadge,
} from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { formatDate, formatDateTime, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import {
  getCustomerDaysSinceLastOrder,
  isCustomerReorderDue,
} from '../automation/automationEngine';
import { deriveInvoiceStatus } from '../invoices/invoiceService';
import { useErp } from '../store/useErp';
import { CustomerFormModal } from './CustomerFormModal';

type ProfileTab = 'quotes' | 'orders' | 'invoices' | 'leads' | 'activity';

export function CustomerProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { db, updateCustomer } = useErp();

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
            to="/customers"
            className="rounded-lg bg-lavender-600 px-4 py-2 text-sm font-medium text-white hover:bg-lavender-700"
          >
            Back to Customers
          </Link>
        }
      />
    );
  }

  const today = todayISO();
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
  const relatedActivity = db.activities
    .filter(
      (a) =>
        a.customerId === customer.id || a.entityId === customer.id,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const validOrders = relatedOrders.filter((o) => o.status !== 'Cancelled');
  const lifetimeRevenue = validOrders.reduce((s, o) => s + o.total, 0);
  const openBalance = relatedInvoices
    .filter((inv) => {
      const st = deriveInvoiceStatus(inv, today);
      return st !== 'Draft' && st !== 'Paid';
    })
    .reduce((s, inv) => s + inv.balanceDue, 0);

  const { daysSinceLastOrder, lastOrderDate } = getCustomerDaysSinceLastOrder(
    customer,
    db.orders,
    today,
  );
  const reorderDue =
    db.settings.automation.enableCustomerReorderReminder &&
    isCustomerReorderDue(
      customer,
      db.orders,
      db.settings.automation.customerReorderReminderDays,
      today,
    );

  const notesKey = `${customer.id}:${customer.notes}`;
  const notesDraft =
    notesState && notesState.customerKey === notesKey
      ? notesState.value
      : customer.notes;

  const handleSaveNotes = () => {
    updateCustomer(customer.id, {
      type: customer.type,
      name: customer.name,
      companyName: customer.companyName,
      email: customer.email,
      phone: customer.phone,
      billingAddress: customer.billingAddress,
      shippingAddress: customer.shippingAddress,
      paymentTerms: customer.paymentTerms,
      taxExempt: customer.taxExempt,
      assignedRep: customer.assignedRep,
      status: customer.status,
      notes: notesDraft,
    });
    setNotesState(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/customers"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Customers
        </Link>

        <PageHeader
          title={displayName}
          description={`${customer.accountCode} • ${
            customer.type === 'company' ? `Primary Contact: ${customer.name}` : 'Individual Account'
          } • Assigned Rep: ${customer.assignedRep}`}
          actions={
            <>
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
                  navigate(`/quotes?newForCustomer=${customer.id}`)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-lavender-700"
              >
                <FileSpreadsheet className="h-4 w-4" />
                New Quote
              </button>
            </>
          }
        />
      </div>

      {reorderDue && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                Customer Reorder Reminder
              </p>
              <p className="text-xs text-amber-800">
                This repeat account has not placed an order in{' '}
                <strong>{daysSinceLastOrder} days</strong> (last order:{' '}
                {formatDate(lastOrderDate)}, threshold:{' '}
                {db.settings.automation.customerReorderReminderDays} days).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/quotes?newForCustomer=${customer.id}`)}
            className="shrink-0 rounded-lg bg-amber-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-950"
          >
            Create Reorder Quote
          </button>
        </div>
      )}

      {/* Account Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Lifetime Revenue</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {formatCurrency(lifetimeRevenue)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Orders</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {validOrders.length}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Open Balance</p>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${
              openBalance > 0 ? 'text-amber-700' : 'text-navy-900'
            }`}
          >
            {formatCurrency(openBalance)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Last Order Date</p>
          <p className="mt-1 text-xl font-semibold text-navy-900 tabular-nums">
            {lastOrderDate ? formatDate(lastOrderDate) : '—'}
          </p>
        </div>
      </div>

      {/* Details + Notes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-[#e8e7f5] bg-white p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy-900">
              Contact & Billing Details
            </h2>
            <div className="flex gap-1.5">
              <Badge tone={customer.status === 'Active' ? 'emerald' : 'slate'}>
                {customer.status}
              </Badge>
              <Badge tone="lavender">
                {customer.type === 'company' ? (
                  <Building2 className="h-3 w-3" />
                ) : (
                  <User className="h-3 w-3" />
                )}
                {customer.type === 'company' ? 'Company' : 'Individual'}
              </Badge>
            </div>
          </div>

          <dl className="space-y-2.5 text-sm">
            <div className="flex items-start gap-2.5 text-slate-700">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <div>
                <dt className="sr-only">Email</dt>
                <dd>{customer.email || 'No email on file'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-slate-700">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <div>
                <dt className="sr-only">Phone</dt>
                <dd>{customer.phone || 'No phone on file'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-slate-700">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <div className="space-y-1 text-xs">
                <p>
                  <strong className="font-medium text-slate-600">Billing:</strong>{' '}
                  {customer.billingAddress || 'Not specified'}
                </p>
                <p>
                  <strong className="font-medium text-slate-600">Shipping:</strong>{' '}
                  {customer.shippingAddress || 'Not specified'}
                </p>
              </div>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              Terms: <strong className="text-navy-900">{customer.paymentTerms}</strong>
            </span>
            <span>•</span>
            <span>
              Tax Status:{' '}
              <strong className="text-navy-900">
                {customer.taxExempt ? 'Tax Exempt' : 'Standard Wholesale Tax'}
              </strong>
            </span>
          </div>
        </section>

        <section className="rounded-2xl border border-[#e8e7f5] bg-white p-5 lg:col-span-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy-900">
              Account Notes
            </h2>
            <button
              type="button"
              onClick={handleSaveNotes}
              disabled={notesDraft === customer.notes}
              className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5" />
              Save Notes
            </button>
          </div>
          <textarea
            rows={5}
            value={notesDraft}
            onChange={(e) =>
              setNotesState({ customerKey: notesKey, value: e.target.value })
            }
            aria-label="Customer account notes"
            placeholder="Add delivery instructions, buyer contacts, or pricing agreements..."
            className="w-full rounded-lg border border-[#deddf0] p-3 text-sm text-slate-800 focus:border-lavender-500 focus:outline-hidden"
          />
        </section>
      </div>

      {/* Related Records Tabs */}
      <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
        <div className="flex flex-wrap border-b border-[#e8e7f5] bg-[#fafafe] px-4">
          {(
            [
              ['orders', `Orders (${relatedOrders.length})`],
              ['quotes', `Quotes (${relatedQuotes.length})`],
              ['invoices', `Invoices (${relatedInvoices.length})`],
              ['leads', `Leads (${relatedLeads.length})`],
              ['activity', `Activity (${relatedActivity.length})`],
            ] as Array<[ProfileTab, string]>
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setActiveTab(tabKey)}
              className={`border-b-2 px-4 py-3 text-xs font-semibold transition ${
                activeTab === tabKey
                  ? 'border-lavender-600 text-lavender-700'
                  : 'border-transparent text-slate-600 hover:text-navy-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-4">
          {activeTab === 'orders' && (
            <div className="overflow-x-auto">
              {relatedOrders.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No sales orders for this customer yet.
                </p>
              ) : (
                <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
                  <thead className="text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Order #</th>
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Order Status</th>
                      <th className="py-2 pr-4">Delivery</th>
                      <th className="py-2 pr-4">Payment</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {relatedOrders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="py-2.5 pr-4 font-mono text-xs font-semibold">
                          <Link
                            to={`/orders?orderId=${ord.id}`}
                            className="text-lavender-700 hover:underline"
                          >
                            {ord.orderNumber}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600 tabular-nums">
                          {formatDate(ord.orderDate)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <OrderStatusBadge status={ord.status} />
                        </td>
                        <td className="py-2.5 pr-4">
                          <DeliveryStatusBadge status={ord.deliveryStatus} />
                        </td>
                        <td className="py-2.5 pr-4">
                          <PaymentStatusBadge status={ord.paymentStatus} />
                        </td>
                        <td className="py-2.5 text-right font-medium tabular-nums">
                          {formatCurrency(ord.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'quotes' && (
            <div className="overflow-x-auto">
              {relatedQuotes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No quotes issued for this customer yet.
                </p>
              ) : (
                <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
                  <thead className="text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Quote #</th>
                      <th className="py-2 pr-4">Issued</th>
                      <th className="py-2 pr-4">Expires</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {relatedQuotes.map((qt) => (
                      <tr key={qt.id}>
                        <td className="py-2.5 pr-4 font-mono text-xs font-semibold">
                          <Link
                            to={`/quotes?quoteId=${qt.id}`}
                            className="text-lavender-700 hover:underline"
                          >
                            {qt.quoteNumber}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600 tabular-nums">
                          {formatDate(qt.issueDate)}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600 tabular-nums">
                          {formatDate(qt.expiryDate)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <QuoteStatusBadge status={qt.status} />
                        </td>
                        <td className="py-2.5 text-right font-medium tabular-nums">
                          {formatCurrency(qt.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'invoices' && (
            <div className="overflow-x-auto">
              {relatedInvoices.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No invoices created for this customer yet.
                </p>
              ) : (
                <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
                  <thead className="text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Invoice #</th>
                      <th className="py-2 pr-4">Due Date</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4 text-right">Total</th>
                      <th className="py-2 text-right">Balance Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {relatedInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 pr-4 font-mono text-xs font-semibold">
                          <Link
                            to={`/invoices?invoiceId=${inv.id}`}
                            className="text-lavender-700 hover:underline"
                          >
                            {inv.invoiceNumber}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600 tabular-nums">
                          {formatDate(inv.dueDate)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <InvoiceStatusBadge
                            status={deriveInvoiceStatus(inv, today)}
                          />
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          {formatCurrency(inv.total)}
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums">
                          {formatCurrency(inv.balanceDue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'leads' && (
            <div className="overflow-x-auto">
              {relatedLeads.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No linked leads for this account.
                </p>
              ) : (
                <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
                  <thead className="text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Lead</th>
                      <th className="py-2 pr-4">Stage</th>
                      <th className="py-2 pr-4">Owner</th>
                      <th className="py-2 text-right">Est. Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {relatedLeads.map((ld) => (
                      <tr key={ld.id}>
                        <td className="py-2.5 pr-4 font-medium">
                          <Link
                            to={`/leads?leadId=${ld.id}`}
                            className="text-lavender-700 hover:underline"
                          >
                            {ld.company}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-4">
                          <LeadStageBadge stage={ld.status} />
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">
                          {ld.owner}
                        </td>
                        <td className="py-2.5 text-right font-medium tabular-nums">
                          {formatCurrency(ld.estimatedValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'activity' && (
            <div>
              {relatedActivity.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No activity history recorded for this customer yet.
                </p>
              ) : (
                <ol className="space-y-3">
                  {relatedActivity.map((act) => (
                    <li
                      key={act.id}
                      className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2.5 last:border-0"
                    >
                      <div>
                        <p className="text-sm font-medium text-navy-900">
                          {act.title}
                        </p>
                        <p className="text-xs text-slate-600">
                          {act.description}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-slate-400 tabular-nums">
                        {formatDateTime(act.createdAt)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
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
