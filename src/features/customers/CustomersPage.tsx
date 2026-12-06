import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ListFilter,
  Plus,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import type { Customer } from '../../types/erp';
import { formatDate, todayISO } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import {
  getCustomerDaysSinceLastOrder,
  isCustomerReorderDue,
} from '../automation/automationEngine';
import { deriveInvoiceStatus } from '../invoices/invoiceService';
import { useErp } from '../store/useErp';
import { CustomerFormModal } from './CustomerFormModal';

type SortKey = 'name' | 'revenue' | 'lastOrder' | 'balance';

const PAGE_SIZE = 8;

export function CustomersPage() {
  const { db } = useErp();

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'company' | 'individual'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Inactive' | 'REORDER'>('ALL');
  const [repFilter, setRepFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('revenue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  const today = todayISO();
  const reorderThreshold = db.settings.automation.customerReorderReminderDays;

  const enrichedCustomers = useMemo(() => {
    return db.customers.map((customer) => {
      const orders = db.orders.filter(
        (o) => o.customerId === customer.id && o.status !== 'Cancelled',
      );
      const lifetimeRevenue = orders.reduce((s, o) => s + o.total, 0);
      const openInvoices = db.invoices.filter((inv) => {
        if (inv.customerId !== customer.id) return false;
        const st = deriveInvoiceStatus(inv, today);
        return st !== 'Draft' && st !== 'Paid';
      });
      const openBalance = openInvoices.reduce((s, i) => s + i.balanceDue, 0);
      const { lastOrderDate, daysSinceLastOrder } = getCustomerDaysSinceLastOrder(
        customer,
        db.orders,
        today,
      );
      const reorderDue =
        db.settings.automation.enableCustomerReorderReminder &&
        isCustomerReorderDue(customer, db.orders, reorderThreshold, today);

      return {
        customer,
        displayName: customer.companyName || customer.name,
        ordersCount: orders.length,
        lifetimeRevenue,
        openBalance,
        lastOrderDate,
        daysSinceLastOrder,
        reorderDue,
      };
    });
  }, [
    db.customers,
    db.invoices,
    db.orders,
    db.settings.automation.enableCustomerReorderReminder,
    reorderThreshold,
    today,
  ]);

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = enrichedCustomers.filter((entry) => {
      const c = entry.customer;
      if (typeFilter !== 'ALL' && c.type !== typeFilter) return false;
      if (statusFilter === 'Active' && c.status !== 'Active') return false;
      if (statusFilter === 'Inactive' && c.status !== 'Inactive') return false;
      if (statusFilter === 'REORDER' && !entry.reorderDue) return false;
      if (repFilter !== 'ALL' && c.assignedRep !== repFilter) return false;

      if (q) {
        return (
          c.name.toLowerCase().includes(q) ||
          c.companyName.toLowerCase().includes(q) ||
          c.accountCode.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return a.displayName.localeCompare(b.displayName) * dir;
        case 'revenue':
          return (a.lifetimeRevenue - b.lifetimeRevenue) * dir;
        case 'balance':
          return (a.openBalance - b.openBalance) * dir;
        case 'lastOrder':
          return (
            (a.lastOrderDate ?? '').localeCompare(b.lastOrderDate ?? '') * dir
          );
      }
    });
    return list;
  }, [
    enrichedCustomers,
    query,
    repFilter,
    sortBy,
    sortDir,
    statusFilter,
    typeFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSorted.slice(start, start + PAGE_SIZE);
  }, [filteredAndSorted, safePage]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="B2B wholesale accounts and individual buyers with order history and reorder alerts."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingCustomer(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            New Customer
          </button>
        }
      />

      {/* Search, Filters & Sort Controls */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search company, contact, code, email..."
              aria-label="Search customers"
              className="w-full rounded-lg border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'ALL' | 'company' | 'individual');
              setPage(1);
            }}
            aria-label="Filter by customer type"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Types</option>
            <option value="company">Company</option>
            <option value="individual">Individual</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(
                e.target.value as 'ALL' | 'Active' | 'Inactive' | 'REORDER',
              );
              setPage(1);
            }}
            aria-label="Filter by status"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="REORDER">Reorder Reminder Due</option>
          </select>

          <select
            value={repFilter}
            onChange={(e) => {
              setRepFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by assigned rep"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Reps</option>
            {db.settings.reps.map((rep) => (
              <option key={rep} value={rep}>
                {rep}
              </option>
            ))}
          </select>

          <div className="flex gap-1.5">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort customers by"
              className="w-full rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
            >
              <option value="revenue">Sort: Revenue</option>
              <option value="name">Sort: Name</option>
              <option value="lastOrder">Sort: Last Order</option>
              <option value="balance">Sort: Balance</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              aria-label="Toggle sort direction"
              className="shrink-0 rounded-lg border border-[#deddf0] bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              {sortDir === 'asc' ? 'Asc' : 'Desc'}
            </button>
          </div>
        </div>
      </div>

      {/* Customer Directory Table */}
      {pagedRows.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" />}
          title="No customers found"
          description="Adjust your search or filters, or create a new customer account."
          action={
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setTypeFilter('ALL');
                setStatusFilter('ALL');
                setRepFilter('ALL');
                setPage(1);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#deddf0] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#fafafe]"
            >
              <ListFilter className="h-4 w-4" />
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Type & Terms</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Lifetime Revenue</th>
                  <th className="px-4 py-3 text-right">Open Balance</th>
                  <th className="px-4 py-3">Last Order</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.map(
                  ({
                    customer,
                    displayName,
                    ordersCount,
                    lifetimeRevenue,
                    openBalance,
                    lastOrderDate,
                    daysSinceLastOrder,
                    reorderDue,
                  }) => (
                    <tr key={customer.id} className="hover:bg-lavender-50/40">
                      <td className="px-4 py-3">
                        <Link
                          to={`/customers/${customer.id}`}
                          className="group block"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-navy-900 group-hover:text-lavender-700">
                              {displayName}
                            </span>
                            {customer.status === 'Inactive' && (
                              <Badge tone="slate">Inactive</Badge>
                            )}
                            {reorderDue && (
                              <Badge tone="amber">
                                <RefreshCw className="h-3 w-3" /> Reorder due
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono">{customer.accountCode}</span>
                            {customer.companyName && ` • ${customer.name}`}
                            {customer.email && ` • ${customer.email}`}
                          </p>
                        </Link>
                      </td>

                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5">
                          {customer.type === 'company' ? (
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <User className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          <span className="capitalize">{customer.type}</span>
                        </div>
                        <p className="mt-0.5 text-slate-500">
                          {customer.paymentTerms}
                          {customer.taxExempt ? ' • Tax Exempt' : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-slate-700">
                        {customer.assignedRep}
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                        {ordersCount}
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-navy-900 tabular-nums">
                        {formatCurrency(lifetimeRevenue)}
                      </td>

                      <td
                        className={`px-4 py-3 text-right font-medium tabular-nums ${
                          openBalance > 0 ? 'text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        {formatCurrency(openBalance)}
                      </td>

                      <td className="px-4 py-3 text-xs tabular-nums">
                        {lastOrderDate ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {formatDate(lastOrderDate)}
                            </p>
                            <p className="text-slate-500">
                              {daysSinceLastOrder}d ago
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No orders yet</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/customers/${customer.id}`}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Profile
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomer(customer);
                              setFormOpen(true);
                            }}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={filteredAndSorted.length}
            onPageChange={setPage}
          />
        </div>
      )}

      <CustomerFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingCustomer={editingCustomer}
      />
    </div>
  );
}
